import "server-only";
import type { Attempt, CheckAttribute, ModelPhoto, ProductStage, RetryKind, Run, RunProduct, Verdict } from "@/lib/types";
import { findProduct } from "./catalog";
import { type AttemptRow, type ModelRow, type RunProductRow, type RunRow, getDb, nowIso } from "./db";
import { ApiFailure, MESSAGES } from "./errors";
import { type StoredPick, publicPick } from "./pick";
import type { Visitor } from "./visitor";

// Reading runs from SQLite and turning rows into the contract types in lib/types.ts.

export function modelPhoto(row: ModelRow): ModelPhoto {
  return {
    id: row.id,
    kind: row.kind,
    url: `/api/files/models/${row.id}.jpg`,
    consentAt: row.consent_at,
    expiresAt: row.expires_at,
  };
}

export function getModel(id: string): ModelRow | undefined {
  return getDb().prepare("SELECT * FROM models WHERE id = ?").get(id) as ModelRow | undefined;
}

/** A model this visitor may use: the house model, or their own visitor photo that has not expired. */
export function usableModel(id: string, visitor: Visitor): ModelRow | undefined {
  const row = getModel(id);
  if (!row) return undefined;
  if (row.kind === "house") return row;
  if (row.visitor_id !== visitor.id) return undefined;
  if (row.expires_at && Date.parse(row.expires_at) <= Date.now()) return undefined;
  return row;
}

export function houseModel(): ModelRow | undefined {
  return getModel("house");
}

export function pinnedRunId(): string | null {
  const row = getDb().prepare("SELECT id FROM runs WHERE pinned = 1 LIMIT 1").get() as { id: string } | undefined;
  return row?.id ?? null;
}

export function getRunRow(id: string): RunRow | undefined {
  return getDb().prepare("SELECT * FROM runs WHERE id = ?").get(id) as RunRow | undefined;
}

/**
 * Who may open a run: everyone for the pinned run and for runs on the house model (the run page
 * link can be shared); only the visitor who uploaded the photo for runs on a visitor photo.
 */
export function canView(run: RunRow, model: ModelRow, visitor: Visitor): boolean {
  if (run.pinned) return true;
  if (model.kind === "house") return true;
  return model.visitor_id === visitor.id && run.visitor_id === visitor.id;
}

/** Retry and toggle: the visitor who started the run, or the owner; on the pinned run, only the owner. */
export function canEdit(run: RunRow, visitor: Visitor): boolean {
  if (visitor.owner) return true;
  return !run.pinned && run.visitor_id === visitor.id;
}

/** Loads a run the visitor may view, or throws the contract 404. */
export function viewableRun(id: string, visitor: Visitor): { run: RunRow; model: ModelRow } {
  const run = getRunRow(id);
  const model = run ? getModel(run.model_id) : undefined;
  if (!run || !model || !canView(run, model, visitor)) throw new ApiFailure(404, "not_found", MESSAGES.runNotFound);
  return { run, model };
}

/**
 * Loads a product the visitor may retry or toggle, or throws the contract error:
 * 404 not_found, 403 pinned_run (a visitor on the recorded run), 403 forbidden.
 */
export function editableProduct(
  runId: string,
  productId: string,
  visitor: Visitor,
): { run: RunRow; model: ModelRow; row: RunProductRow; attempts: AttemptRow[] } {
  const { run, model } = viewableRun(runId, visitor);
  const row = productRow(run.id, productId);
  if (!row) throw new ApiFailure(404, "not_found", MESSAGES.productNotFound);
  if (run.pinned && !visitor.owner) throw new ApiFailure(403, "pinned_run", MESSAGES.pinnedRun);
  if (!canEdit(run, visitor)) throw new ApiFailure(403, "forbidden", MESSAGES.forbidden);
  return { run, model, row, attempts: attemptRows(run.id, productId) };
}

export function productRows(runId: string): RunProductRow[] {
  return getDb().prepare("SELECT * FROM run_products WHERE run_id = ? ORDER BY position").all(runId) as RunProductRow[];
}

export function productRow(runId: string, productId: string): RunProductRow | undefined {
  return getDb().prepare("SELECT * FROM run_products WHERE run_id = ? AND product_id = ?").get(runId, productId) as
    | RunProductRow
    | undefined;
}

export function attemptRows(runId: string, productId?: string): AttemptRow[] {
  const db = getDb();
  if (productId)
    return db
      .prepare("SELECT * FROM attempts WHERE run_id = ? AND product_id = ? ORDER BY attempt")
      .all(runId, productId) as AttemptRow[];
  return db.prepare("SELECT * FROM attempts WHERE run_id = ? ORDER BY product_id, attempt").all(runId) as AttemptRow[];
}

export function storedPick(row: RunProductRow): StoredPick | null {
  return row.pick_json ? (JSON.parse(row.pick_json) as StoredPick) : null;
}

function parseAttributes(json: string | null): CheckAttribute[] {
  if (!json) return [];
  try {
    return JSON.parse(json) as CheckAttribute[];
  } catch {
    return [];
  }
}

export function attemptView(a: AttemptRow): Attempt {
  return {
    attempt: a.attempt,
    imageId: a.image_id,
    status: a.status,
    startedAt: a.started_at,
    elapsedMs: a.elapsed_ms,
    resultUrl: a.result_file ? `/api/files/${a.result_file}` : null,
    verdict: (a.verdict as Verdict | null) ?? null,
    reason: a.reason,
    attributes: parseAttributes(a.attributes_json),
    failureMessage: a.failure_message,
  };
}

/** Photos of the product that no attempt has used yet, in rank order. */
export function unusedImageIds(pick: StoredPick | null, attempts: AttemptRow[]): string[] {
  if (!pick) return [];
  const used = new Set(attempts.map((a) => a.image_id));
  return pick.rankedImageIds.filter((id) => !used.has(id));
}

/** The verdict and reason from the last checked attempt, else the product's own (no usable photo). */
export function productVerdict(row: RunProductRow, attempts: AttemptRow[]): { verdict: Verdict | null; reason: string | null } {
  for (let i = attempts.length - 1; i >= 0; i--) {
    if (attempts[i].verdict) return { verdict: attempts[i].verdict as Verdict, reason: attempts[i].reason };
  }
  return { verdict: (row.verdict as Verdict | null) ?? null, reason: row.reason };
}

export function retryFor(row: RunProductRow, attempts: AttemptRow[]): { kind: RetryKind; costsCredit: boolean } | null {
  if (row.stage === "failed") {
    if (row.failed_step === "pick") return { kind: "pick", costsCredit: false };
    if (row.failed_step === "tryon") return { kind: "tryon", costsCredit: true };
    if (row.failed_step === "check") return { kind: "check", costsCredit: false };
    return null; // "person" and "credits" have no retry
  }
  if (row.stage === "done") {
    const { verdict } = productVerdict(row, attempts);
    if (verdict === "fix_image" && unusedImageIds(storedPick(row), attempts).length > 0)
      return { kind: "next_image", costsCredit: true };
  }
  return null;
}

export function productView(row: RunProductRow, attempts: AttemptRow[]): RunProduct {
  const catalogProduct = findProduct(row.product_id);
  const { verdict, reason } = productVerdict(row, attempts);
  return {
    productId: row.product_id,
    name: catalogProduct?.name ?? row.product_id,
    mainImageUrl: catalogProduct?.images[0]?.url ?? "",
    stage: row.stage as ProductStage,
    pick: publicPick(storedPick(row)),
    attempts: attempts.map(attemptView),
    verdict,
    reason,
    enabled: row.enabled === 1,
    failureMessage: row.stage === "failed" ? row.failure_message : null,
    retry: retryFor(row, attempts),
  };
}

export function loadProduct(runId: string, productId: string): RunProduct | undefined {
  const row = productRow(runId, productId);
  if (!row) return undefined;
  return productView(row, attemptRows(runId, productId));
}

export function runView(run: RunRow, model: ModelRow, visitor: Visitor): Run {
  const attempts = attemptRows(run.id);
  const byProduct = new Map<string, AttemptRow[]>();
  for (const a of attempts) {
    const list = byProduct.get(a.product_id) ?? [];
    list.push(a);
    byProduct.set(a.product_id, list);
  }
  return {
    id: run.id,
    status: run.finished_at ? "done" : "running",
    pinned: run.pinned === 1,
    editable: canEdit(run, visitor),
    model: modelPhoto(model),
    createdAt: run.created_at,
    finishedAt: run.finished_at,
    serverTime: nowIso(),
    products: productRows(run.id).map((row) => productView(row, byProduct.get(row.product_id) ?? [])),
  };
}

/** Sets finished_at when every product is done or failed; clears it when one is open again. */
export function refreshRunStatus(runId: string): void {
  const db = getDb();
  const open = db
    .prepare("SELECT COUNT(*) AS n FROM run_products WHERE run_id = ? AND stage NOT IN ('done', 'failed')")
    .get(runId) as { n: number };
  if (open.n === 0) db.prepare("UPDATE runs SET finished_at = COALESCE(finished_at, ?) WHERE id = ?").run(nowIso(), runId);
  else db.prepare("UPDATE runs SET finished_at = NULL WHERE id = ?").run(runId);
}

export function idempotencyKey(runId: string, productId: string, attempt: number): string {
  return `${runId}-${productId}-${attempt}`;
}

/** Adds the next attempt of a product, waiting for a try-on slot, and moves the product to `waiting`. */
export function addAttempt(runId: string, productId: string, imageId: string): number {
  const db = getDb();
  const last = db
    .prepare("SELECT COALESCE(MAX(attempt), 0) AS n FROM attempts WHERE run_id = ? AND product_id = ?")
    .get(runId, productId) as { n: number };
  const attempt = last.n + 1;
  db.prepare(
    `INSERT INTO attempts (run_id, product_id, attempt, image_id, idempotency_key, status)
     VALUES (?, ?, ?, ?, ?, 'pending')`,
  ).run(runId, productId, attempt, imageId, idempotencyKey(runId, productId, attempt));
  db.prepare(
    "UPDATE run_products SET stage = 'waiting', failed_step = NULL, failure_message = NULL WHERE run_id = ? AND product_id = ?",
  ).run(runId, productId);
  return attempt;
}
