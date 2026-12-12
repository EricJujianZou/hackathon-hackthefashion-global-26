import "server-only";
import fs from "node:fs";
import { InsufficientCreditsError, RateLimitError, ValidationError, friendlyMessage } from "clothsy-ai";
import type { CheckAttribute } from "@/lib/types";
import { findImage, findProduct, imageFilePath } from "./catalog";
import {
  NoClothsyKeyError,
  createTryOn,
  downloadResult,
  getCredits,
  retrieveTryOn,
  setCachedCredits,
  uploadImage,
} from "./clothsy";
import { LIMITS, config } from "./config";
import { type AttemptRow, type ModelRow, type RunProductRow, getDb, nowIso } from "./db";
import { extFromContentType, forClothsy, forOpenAI, readData, removeData, resultRel, writeData } from "./files";
import { checkResult, pickPhotos } from "./openai";
import { buildPick } from "./pick";
import { addAttempt, getModel, refreshRunStatus, storedPick } from "./runs";
import { isUnchanged } from "./unchanged";
import {
  GARMENT_REJECTED_REASON,
  NO_USABLE_PHOTO_REASON,
  UNCHANGED_NOTE,
  UNCHANGED_REASON,
  allMismatch,
  decideVerdict,
  verdictReason,
} from "./verdict";

// The background queue (ARCH.md, POST /api/runs, "Background work after 201"). One per
// process, kept on globalThis and started by instrumentation.ts. SQLite is the source of
// truth: every step reads its work from the product stage, so a restart picks up where it
// stopped. In memory are only the sets of tasks in flight, the rate limit windows and the
// time of each try-on's last poll.

export const MESSAGES = {
  pickFailed: "The photo pick did not finish. Retry it, it uses no credit.",
  checkFailed: "The check did not finish. Retry it, it uses no credit.",
  tryonFailed: "That try-on did not finish. Your credit has been returned.",
  timedOut: "Clothsy did not finish in 10 minutes.",
  downloadFailed: "The try-on result could not be downloaded.",
  personRejected: "Clothsy could not use this photo. Use a clear, well-lit photo of just you, facing the camera.",
  noCredits: "Out of try-on credits",
  noKey: "Live try-ons are off on this server.",
};

/** At most `perMinute` takes in any 60 s window. */
export class TokenBucket {
  private taken: number[] = [];
  constructor(
    readonly perMinute: number,
    private readonly now: () => number = Date.now,
  ) {}

  private prune(): void {
    const cutoff = this.now() - 60_000;
    while (this.taken.length && this.taken[0] <= cutoff) this.taken.shift();
  }

  tryTake(): boolean {
    this.prune();
    if (this.taken.length >= this.perMinute) return false;
    this.taken.push(this.now());
    return true;
  }

  msUntilFree(): number {
    this.prune();
    if (this.taken.length < this.perMinute) return 0;
    return Math.max(1, this.taken[0] + 60_000 - this.now());
  }

  async take(): Promise<void> {
    while (!this.tryTake()) await sleep(Math.min(this.msUntilFree(), 5_000));
  }

  count(): number {
    this.prune();
    return this.taken.length;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function productKey(runId: string, productId: string): string {
  return `${runId}|${productId}`;
}

function attemptKey(a: { run_id: string; product_id: string; attempt: number }): string {
  return `${a.run_id}|${a.product_id}|${a.attempt}`;
}

export interface QueueOptions {
  backoffMs?: number;
  now?: () => number;
}

export class TryonQueue {
  readonly starts: TokenBucket;
  readonly polls: TokenBucket;
  readonly uploads: TokenBucket;
  private readonly backoffMs: number;
  private started = false;
  private timers: NodeJS.Timeout[] = [];
  private pumpScheduled = false;
  private picking = new Set<string>();
  private checking = new Set<string>();
  private starting = new Set<string>();
  private polling = new Set<string>();
  private lastPoll = new Map<string, number>();
  private pollFailures = new Map<string, number>();
  private uploadsInFlight = new Map<string, Promise<string>>();
  private tasks = new Set<Promise<void>>();
  private lastCleanup = 0;
  private pausedForCredits = false;
  private lastCreditCheck = 0;

  constructor(opts: QueueOptions = {}) {
    const now = opts.now ?? Date.now;
    this.starts = new TokenBucket(LIMITS.startsPerMinute, now);
    this.polls = new TokenBucket(LIMITS.pollsPerMinute, now);
    this.uploads = new TokenBucket(LIMITS.uploadsPerMinute, now);
    this.backoffMs = opts.backoffMs ?? 1000;
  }

  /* ---------- lifecycle ---------- */

  /** Recovers state after a restart and starts the timers. Idempotent. */
  start(): void {
    if (this.started) return;
    this.started = true;
    this.recover();
    const tick = setInterval(() => void this.tick(), 1_000);
    tick.unref?.();
    this.timers.push(tick);
    this.kick();
  }

  stop(): void {
    this.started = false;
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
  }

  get paused(): boolean {
    return this.pausedForCredits;
  }

  /** Products that were in `picking` go back to `queued`; everything else resumes from its stage. */
  recover(): void {
    getDb().prepare("UPDATE run_products SET stage = 'queued' WHERE stage = 'picking'").run();
  }

  /** Schedules a pump soon when the queue is running. Route handlers call this after a change. */
  kick(): void {
    if (!this.started || this.pumpScheduled) return;
    this.pumpScheduled = true;
    setImmediate(() => {
      this.pumpScheduled = false;
      this.pump();
    });
  }

  /** Waits for every task in flight, including tasks those tasks start. For tests. */
  async idle(): Promise<void> {
    while (this.tasks.size) await Promise.allSettled([...this.tasks]);
  }

  private spawn(fn: () => Promise<void>): void {
    const task = fn()
      .catch((err) => console.error("[queue]", err))
      .finally(() => {
        this.tasks.delete(task);
        this.kick();
      });
    this.tasks.add(task);
  }

  async tick(): Promise<void> {
    try {
      if (this.pausedForCredits && Date.now() - this.lastCreditCheck > LIMITS.creditCacheMs) {
        this.lastCreditCheck = Date.now();
        const credits = await getCredits({ fresh: true }).catch(() => 0);
        if (credits > config.creditFloor()) this.pausedForCredits = false;
      }
      this.pump();
      this.pollDue();
      if (Date.now() - this.lastCleanup > 3_600_000) {
        this.lastCleanup = Date.now();
        cleanupExpired();
      }
    } catch (err) {
      console.error("[queue] tick", err);
    }
  }

  /* ---------- scheduling ---------- */

  /** Starts every step that has a free slot: picks, checks and try-on starts. */
  pump(): void {
    const db = getDb();

    // 1. Pick, at most 4 at once, oldest run first.
    const pickRoom = LIMITS.pickConcurrency - this.picking.size;
    if (pickRoom > 0) {
      const rows = db
        .prepare(
          `SELECT p.run_id, p.product_id FROM run_products p JOIN runs r ON r.id = p.run_id
           WHERE p.stage = 'queued' ORDER BY r.created_at, p.position LIMIT ?`,
        )
        .all(pickRoom) as { run_id: string; product_id: string }[];
      for (const row of rows) {
        const moved = db
          .prepare("UPDATE run_products SET stage = 'picking' WHERE run_id = ? AND product_id = ? AND stage = 'queued'")
          .run(row.run_id, row.product_id);
        if (moved.changes !== 1) continue;
        const key = productKey(row.run_id, row.product_id);
        this.picking.add(key);
        this.spawn(() => this.doPick(row.run_id, row.product_id).finally(() => this.picking.delete(key)));
      }
    }

    // 2. Check, at most 4 at once.
    const checkRows = db
      .prepare(
        `SELECT p.run_id, p.product_id FROM run_products p JOIN runs r ON r.id = p.run_id
         WHERE p.stage = 'checking' ORDER BY r.created_at, p.position`,
      )
      .all() as { run_id: string; product_id: string }[];
    for (const row of checkRows) {
      if (this.checking.size >= LIMITS.checkConcurrency) break;
      const key = productKey(row.run_id, row.product_id);
      if (this.checking.has(key)) continue;
      this.checking.add(key);
      this.spawn(() => this.doCheck(row.run_id, row.product_id).finally(() => this.checking.delete(key)));
    }

    // 3. Try-on starts, at most 3 open at once across all runs, first in first out.
    const open = db
      .prepare("SELECT * FROM attempts WHERE status = 'pending' AND started_at IS NOT NULL ORDER BY rowid")
      .all() as AttemptRow[];
    // A start that was in flight when the process stopped is sent again with the same Idempotency-Key.
    for (const a of open) {
      if (!a.clothsy_tryon_id && !this.starting.has(attemptKey(a))) this.beginStart(a);
    }
    const openKeys = new Set([...open.map(attemptKey), ...this.starting]);
    let room = LIMITS.tryonConcurrency - openKeys.size;
    const waiting = db
      .prepare("SELECT * FROM attempts WHERE status = 'pending' AND started_at IS NULL ORDER BY rowid")
      .all() as AttemptRow[];
    if (this.pausedForCredits) {
      // Out of credits: a try-on that reaches the slot queue now fails at once, so no run waits
      // for credits that may not come back.
      for (const a of waiting) if (!this.starting.has(attemptKey(a))) this.failAttempt(a, MESSAGES.noCredits, "credits");
      return;
    }
    if (room <= 0) return;
    for (const a of waiting) {
      if (room <= 0) break;
      if (this.starting.has(attemptKey(a))) continue;
      this.beginStart(a);
      room--;
    }
  }

  private beginStart(a: AttemptRow): void {
    const key = attemptKey(a);
    this.starting.add(key);
    this.spawn(() => this.doStart(a).finally(() => this.starting.delete(key)));
  }

  /** Polls every open try-on whose last poll is at least 3 s old, while poll tokens last. */
  pollDue(force = false): void {
    const rows = getDb()
      .prepare("SELECT * FROM attempts WHERE status = 'pending' AND clothsy_tryon_id IS NOT NULL ORDER BY rowid")
      .all() as AttemptRow[];
    const now = Date.now();
    for (const a of rows) {
      const key = attemptKey(a);
      if (this.polling.has(key)) continue;
      if (!force && now - (this.lastPoll.get(key) ?? 0) < LIMITS.pollIntervalMs) continue;
      if (!this.polls.tryTake()) break;
      this.polling.add(key);
      this.spawn(() => this.doPoll(a).finally(() => this.polling.delete(key)));
    }
  }

  /* ---------- step 1: pick ---------- */

  private async doPick(runId: string, productId: string): Promise<void> {
    const db = getDb();
    const product = findProduct(productId);
    try {
      if (!product) throw new Error(`unknown product ${productId}`);
      const photos = await Promise.all(product.images.map((img) => forOpenAI(fs.readFileSync(imageFilePath(img)))));
      const out = await pickPhotos(product.name, photos);
      const pick = buildPick(product, out);
      if (!pick) {
        db.prepare(
          `UPDATE run_products SET stage = 'done', verdict = 'leave_off', reason = ?
           WHERE run_id = ? AND product_id = ? AND stage = 'picking'`,
        ).run(NO_USABLE_PHOTO_REASON, runId, productId);
      } else {
        db.transaction(() => {
          const saved = db
            .prepare("UPDATE run_products SET pick_json = ? WHERE run_id = ? AND product_id = ? AND stage = 'picking'")
            .run(JSON.stringify(pick), runId, productId);
          if (saved.changes === 1) addAttempt(runId, productId, pick.imageId);
        })();
      }
    } catch (err) {
      console.error(`[queue] pick ${runId} ${productId}:`, err instanceof Error ? err.message : err);
      db.prepare(
        `UPDATE run_products SET stage = 'failed', failed_step = 'pick', failure_message = ?
         WHERE run_id = ? AND product_id = ? AND stage = 'picking'`,
      ).run(MESSAGES.pickFailed, runId, productId);
    }
    refreshRunStatus(runId);
  }

  /* ---------- step 2: try-on ---------- */

  private async withBackoff<T>(fn: () => Promise<T>): Promise<T> {
    const delays = [1, 2, 4];
    for (let i = 0; ; i++) {
      try {
        return await fn();
      } catch (err) {
        if (!(err instanceof RateLimitError) || i >= delays.length) throw err;
        const wait = err.retryAfter !== undefined ? Math.min(err.retryAfter, 30) * 1000 : delays[i] * this.backoffMs;
        await sleep(this.backoffMs < 1000 ? Math.min(wait, delays[i] * this.backoffMs) : wait);
      }
    }
  }

  private upload(key: string, make: () => Promise<{ id: string; expiresAt: string }>, save: (id: string, exp: string) => void) {
    const inFlight = this.uploadsInFlight.get(key);
    if (inFlight) return inFlight;
    const p = (async () => {
      await this.uploads.take();
      const up = await this.withBackoff(make);
      save(up.id, up.expiresAt);
      return up.id;
    })().finally(() => this.uploadsInFlight.delete(key));
    this.uploadsInFlight.set(key, p);
    return p;
  }

  private fresh(expiresAt: string | null): boolean {
    return !!expiresAt && Date.parse(expiresAt) - Date.now() > LIMITS.clothsyIdMarginMs;
  }

  /** The person photo's Clothsy image id, uploaded again when under 10 minutes remain. */
  private async personImageId(model: ModelRow): Promise<string> {
    if (model.clothsy_image_id && this.fresh(model.clothsy_image_expires_at)) return model.clothsy_image_id;
    try {
      return await this.upload(
        `model:${model.id}`,
        async () => uploadImage(await forClothsy(readData(model.file)), `${model.id}.jpg`),
        (id, exp) =>
          getDb().prepare("UPDATE models SET clothsy_image_id = ?, clothsy_image_expires_at = ? WHERE id = ?").run(id, exp, model.id),
      );
    } catch (err) {
      // A rejected upload of the person photo is a person problem, not a garment problem.
      if (err instanceof ValidationError && (err.code === "IMAGE_REJECTED" || err.code === "PERSON_PHOTO_REJECTED"))
        throw new ValidationError(err.message, { code: "PERSON_PHOTO_REJECTED", status: err.status });
      throw err;
    }
  }

  /** The garment photo's Clothsy image id, from the garment_uploads table or a new upload. */
  private async garmentImageId(imageId: string): Promise<string> {
    const row = getDb().prepare("SELECT * FROM garment_uploads WHERE image_id = ?").get(imageId) as
      | { clothsy_image_id: string; expires_at: string }
      | undefined;
    if (row && this.fresh(row.expires_at)) return row.clothsy_image_id;
    const found = findImage(imageId);
    if (!found) throw new Error(`unknown catalogue photo ${imageId}`);
    return this.upload(
      `garment:${imageId}`,
      async () => uploadImage(await forClothsy(fs.readFileSync(imageFilePath(found.image))), `${imageId}.jpg`),
      (id, exp) =>
        getDb()
          .prepare(
            `INSERT INTO garment_uploads (image_id, clothsy_image_id, expires_at) VALUES (?, ?, ?)
             ON CONFLICT(image_id) DO UPDATE SET clothsy_image_id = excluded.clothsy_image_id, expires_at = excluded.expires_at`,
          )
          .run(imageId, id, exp),
    );
  }

  private async doStart(a: AttemptRow): Promise<void> {
    const db = getDb();
    const row = db.prepare("SELECT * FROM run_products WHERE run_id = ? AND product_id = ?").get(a.run_id, a.product_id) as
      | RunProductRow
      | undefined;
    const run = db.prepare("SELECT model_id FROM runs WHERE id = ?").get(a.run_id) as { model_id: string } | undefined;
    const model = run ? getModel(run.model_id) : undefined;
    const pick = row ? storedPick(row) : null;
    if (!row || !model || !pick) return;
    try {
      const personId = await this.personImageId(model);
      const garmentId = await this.garmentImageId(a.image_id);
      await this.starts.take();
      if (!a.started_at) {
        const now = nowIso();
        db.prepare("UPDATE attempts SET started_at = ? WHERE run_id = ? AND product_id = ? AND attempt = ?").run(
          now,
          a.run_id,
          a.product_id,
          a.attempt,
        );
        db.prepare("UPDATE run_products SET stage = 'trying' WHERE run_id = ? AND product_id = ?").run(a.run_id, a.product_id);
      }
      const created = await this.withBackoff(() =>
        createTryOn({ personImageId: personId, garmentImageId: garmentId, title: pick.tryonTitle, idempotencyKey: a.idempotency_key }),
      );
      db.prepare("UPDATE attempts SET clothsy_tryon_id = ? WHERE run_id = ? AND product_id = ? AND attempt = ?").run(
        created.id,
        a.run_id,
        a.product_id,
        a.attempt,
      );
      this.lastPoll.set(attemptKey(a), Date.now());
    } catch (err) {
      this.handleStartError(a, err);
    }
  }

  private handleStartError(a: AttemptRow, err: unknown): void {
    const db = getDb();
    console.error(`[queue] start ${a.idempotency_key}:`, err instanceof Error ? `${err.name} ${err.message}` : err);
    if (err instanceof RateLimitError) {
      // still limited after the backoff: back to waiting, the same Idempotency-Key is used next time
      db.prepare("UPDATE attempts SET started_at = NULL WHERE run_id = ? AND product_id = ? AND attempt = ?").run(
        a.run_id,
        a.product_id,
        a.attempt,
      );
      db.prepare("UPDATE run_products SET stage = 'waiting' WHERE run_id = ? AND product_id = ?").run(a.run_id, a.product_id);
      return;
    }
    if (err instanceof ValidationError && err.code === "PERSON_PHOTO_REJECTED") {
      this.failRunForPerson(a.run_id);
      return;
    }
    if (err instanceof ValidationError && (err.code === "GARMENT_REJECTED" || err.code === "IMAGE_REJECTED")) {
      this.garmentRejected(a);
      return;
    }
    if (err instanceof InsufficientCreditsError) {
      setCachedCredits(0);
      this.pausedForCredits = true;
      this.lastCreditCheck = Date.now();
      this.failAttempt(a, MESSAGES.noCredits, "credits");
      // every try-on still waiting for a slot fails the same way, so no run waits forever
      const waiting = db.prepare("SELECT * FROM attempts WHERE status = 'pending' AND started_at IS NULL").all() as AttemptRow[];
      for (const w of waiting) this.failAttempt(w, MESSAGES.noCredits, "credits");
      return;
    }
    if (err instanceof NoClothsyKeyError) {
      this.failAttempt(a, MESSAGES.noKey, "tryon");
      return;
    }
    if (err instanceof ValidationError) {
      // Any other 4xx at start can mean Clothsy no longer knows a cached image id (for example
      // after an expiry); drop both cached ids so the retry uploads the photos again.
      const run = db.prepare("SELECT model_id FROM runs WHERE id = ?").get(a.run_id) as { model_id: string } | undefined;
      if (run) db.prepare("UPDATE models SET clothsy_image_id = NULL, clothsy_image_expires_at = NULL WHERE id = ?").run(run.model_id);
      db.prepare("DELETE FROM garment_uploads WHERE image_id = ?").run(a.image_id);
    }
    this.failAttempt(a, friendlyMessage(err), "tryon");
  }

  private failAttempt(a: AttemptRow, message: string, step: "tryon" | "credits" | "person"): void {
    const db = getDb();
    db.prepare(
      `UPDATE attempts SET status = 'failed', finished_at = ?, failure_message = ?
       WHERE run_id = ? AND product_id = ? AND attempt = ?`,
    ).run(nowIso(), message, a.run_id, a.product_id, a.attempt);
    db.prepare(
      "UPDATE run_products SET stage = 'failed', failed_step = ?, failure_message = ? WHERE run_id = ? AND product_id = ?",
    ).run(step, message, a.run_id, a.product_id);
    this.lastPoll.delete(attemptKey(a));
    this.pollFailures.delete(attemptKey(a));
    refreshRunStatus(a.run_id);
  }

  /** PERSON_PHOTO_REJECTED: every open product of the run fails, with no retry. */
  private failRunForPerson(runId: string): void {
    const db = getDb();
    const now = nowIso();
    db.transaction(() => {
      db.prepare(
        `UPDATE attempts SET status = 'failed', finished_at = ?, failure_message = ?
         WHERE run_id = ? AND status = 'pending'`,
      ).run(now, MESSAGES.personRejected, runId);
      db.prepare(
        `UPDATE run_products SET stage = 'failed', failed_step = 'person', failure_message = ?
         WHERE run_id = ? AND stage IN ('queued', 'picking', 'waiting', 'trying')`,
      ).run(MESSAGES.personRejected, runId);
    })();
    refreshRunStatus(runId);
  }

  /** GARMENT_REJECTED or IMAGE_REJECTED: the attempt fails and the verdict rules run as if every attribute were a mismatch. */
  private garmentRejected(a: AttemptRow): void {
    const db = getDb();
    const row = db.prepare("SELECT * FROM run_products WHERE run_id = ? AND product_id = ?").get(a.run_id, a.product_id) as RunProductRow;
    const pick = storedPick(row);
    const attempts = db.prepare("SELECT image_id FROM attempts WHERE run_id = ? AND product_id = ?").all(a.run_id, a.product_id) as {
      image_id: string;
    }[];
    const attributes = allMismatch(GARMENT_REJECTED_REASON);
    const verdict = decideVerdict({
      attributes,
      unchanged: false,
      rankedImageIds: pick?.rankedImageIds ?? [],
      usedImageIds: attempts.map((x) => x.image_id),
    });
    db.transaction(() => {
      db.prepare(
        `UPDATE attempts SET status = 'failed', finished_at = ?, failure_message = ?, verdict = ?, reason = ?, attributes_json = ?
         WHERE run_id = ? AND product_id = ? AND attempt = ?`,
      ).run(nowIso(), GARMENT_REJECTED_REASON, verdict, GARMENT_REJECTED_REASON, JSON.stringify(attributes), a.run_id, a.product_id, a.attempt);
      db.prepare(
        "UPDATE run_products SET stage = 'done', failed_step = NULL, failure_message = NULL WHERE run_id = ? AND product_id = ?",
      ).run(a.run_id, a.product_id);
    })();
    refreshRunStatus(a.run_id);
  }

  /* ---------- step 2b: poll ---------- */

  private async doPoll(a: AttemptRow): Promise<void> {
    const key = attemptKey(a);
    const startedMs = a.started_at ? Date.parse(a.started_at) : Date.now();
    try {
      const tryOn = await retrieveTryOn(a.clothsy_tryon_id as string);
      const seenAt = Date.now();
      this.lastPoll.set(key, seenAt);
      if (tryOn.status === "success" && tryOn.resultUrl) {
        await this.storeResult(a, tryOn.resultUrl, seenAt - startedMs);
        return;
      }
      if (tryOn.status === "failed") {
        this.failAttempt(a, tryOn.message?.trim() || MESSAGES.tryonFailed, "tryon");
        return;
      }
      this.pollFailures.delete(key);
    } catch (err) {
      this.lastPoll.set(key, Date.now());
      const failures = (this.pollFailures.get(key) ?? 0) + 1;
      this.pollFailures.set(key, failures);
      console.error(`[queue] poll ${a.idempotency_key} (${failures}):`, err instanceof Error ? err.message : err);
      if (err instanceof DownloadError && failures >= 3) {
        this.failAttempt(a, MESSAGES.downloadFailed, "tryon");
        return;
      }
    }
    if (Date.now() - startedMs > LIMITS.tryonTimeoutMs) this.failAttempt(a, MESSAGES.timedOut, "tryon");
  }

  private async storeResult(a: AttemptRow, url: string, elapsedMs: number): Promise<void> {
    let file: { bytes: Buffer; contentType: string };
    try {
      file = await downloadResult(url);
    } catch (err) {
      throw new DownloadError(err instanceof Error ? err.message : String(err));
    }
    const rel = resultRel(a.run_id, a.product_id, a.attempt, extFromContentType(file.contentType, file.bytes));
    writeData(rel, file.bytes); // unchanged bytes, so the AI label metadata stays in the file
    const db = getDb();
    db.transaction(() => {
      db.prepare(
        `UPDATE attempts SET status = 'success', finished_at = ?, elapsed_ms = ?, result_file = ?
         WHERE run_id = ? AND product_id = ? AND attempt = ?`,
      ).run(nowIso(), Math.max(0, Math.round(elapsedMs)), rel, a.run_id, a.product_id, a.attempt);
      db.prepare("UPDATE run_products SET stage = 'checking' WHERE run_id = ? AND product_id = ?").run(a.run_id, a.product_id);
    })();
    this.lastPoll.delete(attemptKey(a));
    this.pollFailures.delete(attemptKey(a));
  }

  /* ---------- step 3: check ---------- */

  private async doCheck(runId: string, productId: string): Promise<void> {
    const db = getDb();
    try {
      const row = db.prepare("SELECT * FROM run_products WHERE run_id = ? AND product_id = ?").get(runId, productId) as RunProductRow;
      const attempts = db
        .prepare("SELECT * FROM attempts WHERE run_id = ? AND product_id = ? ORDER BY attempt")
        .all(runId, productId) as AttemptRow[];
      const last = attempts[attempts.length - 1];
      const pick = storedPick(row);
      if (!last || last.status !== "success" || !last.result_file || !pick) throw new Error("no stored result to check");
      const run = db.prepare("SELECT model_id FROM runs WHERE id = ?").get(runId) as { model_id: string };
      const model = getModel(run.model_id);
      const garment = findImage(last.image_id);
      if (!model || !garment) throw new Error("model or garment photo missing");

      const result = readData(last.result_file);
      const person = readData(model.file);
      const unchanged = await isUnchanged(result, person);
      let attributes: CheckAttribute[];
      let reason: string;
      if (unchanged) {
        attributes = allMismatch(UNCHANGED_NOTE);
        reason = UNCHANGED_REASON;
      } else {
        const garmentJpeg = await forOpenAI(fs.readFileSync(imageFilePath(garment.image)));
        const out = await checkResult(garmentJpeg, await forOpenAI(person), await forOpenAI(result));
        attributes = out.attributes;
        reason = out.reason;
      }
      const verdict = decideVerdict({
        attributes,
        unchanged,
        rankedImageIds: pick.rankedImageIds,
        usedImageIds: attempts.map((x) => x.image_id),
      });
      db.transaction(() => {
        db.prepare(
          "UPDATE attempts SET verdict = ?, reason = ?, attributes_json = ? WHERE run_id = ? AND product_id = ? AND attempt = ?",
        ).run(verdict, verdictReason(verdict, reason, attributes), JSON.stringify(attributes), runId, productId, last.attempt);
        db.prepare(
          `UPDATE run_products SET stage = 'done', failed_step = NULL, failure_message = NULL,
             enabled = CASE WHEN ? = 'ready' THEN 1 ELSE enabled END
           WHERE run_id = ? AND product_id = ? AND stage = 'checking'`,
        ).run(verdict, runId, productId);
      })();
    } catch (err) {
      console.error(`[queue] check ${runId} ${productId}:`, err instanceof Error ? err.message : err);
      db.prepare(
        `UPDATE run_products SET stage = 'failed', failed_step = 'check', failure_message = ?
         WHERE run_id = ? AND product_id = ? AND stage = 'checking'`,
      ).run(MESSAGES.checkFailed, runId, productId);
    }
    refreshRunStatus(runId);
  }
}

class DownloadError extends Error {}

/* ---------- step 7: hourly cleanup ---------- */

/** Deletes visitor photos with their runs and results 24 h after upload, and unpinned house-model runs after 7 days. */
export function cleanupExpired(now = Date.now()): { models: number; runs: number } {
  const db = getDb();
  const nowIsoStr = new Date(now).toISOString();
  const models = db
    .prepare("SELECT id, file FROM models WHERE kind = 'visitor' AND expires_at IS NOT NULL AND expires_at <= ?")
    .all(nowIsoStr) as { id: string; file: string }[];
  let runs = 0;
  for (const m of models) {
    const runIds = db.prepare("SELECT id FROM runs WHERE model_id = ? AND pinned = 0").all(m.id) as { id: string }[];
    if (db.prepare("SELECT 1 FROM runs WHERE model_id = ? AND pinned = 1").get(m.id)) continue; // never drop the pinned run
    for (const r of runIds) removeData(`results/${r.id}`);
    runs += runIds.length;
    db.prepare("DELETE FROM models WHERE id = ?").run(m.id);
    removeData(m.file);
  }
  const cutoff = new Date(now - LIMITS.houseRunTtlMs).toISOString();
  const old = db
    .prepare("SELECT id FROM runs WHERE model_id = 'house' AND pinned = 0 AND created_at <= ?")
    .all(cutoff) as { id: string }[];
  for (const r of old) {
    removeData(`results/${r.id}`);
    db.prepare("DELETE FROM runs WHERE id = ?").run(r.id);
  }
  return { models: models.length, runs: runs + old.length };
}

/* ---------- singleton ---------- */

const g = globalThis as unknown as { __preflightQueue?: TryonQueue };

export function getQueue(): TryonQueue {
  if (!g.__preflightQueue) g.__preflightQueue = new TryonQueue();
  return g.__preflightQueue;
}

/** Replaces the process queue. For tests. */
export function resetQueue(opts?: QueueOptions): TryonQueue {
  g.__preflightQueue?.stop();
  g.__preflightQueue = new TryonQueue(opts);
  return g.__preflightQueue;
}
