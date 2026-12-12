import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/openai", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/server/openai")>();
  return { ...real, checkPersonPhoto: vi.fn(), pickPhotos: vi.fn(), checkResult: vi.fn() };
});

import { findProduct } from "@/lib/server/catalog";
import { LIMITS } from "@/lib/server/config";
import { getDb } from "@/lib/server/db";
import { checkResult, pickPhotos } from "@/lib/server/openai";
import { TokenBucket, type TryonQueue, cleanupExpired, resetQueue } from "@/lib/server/queue";
import { loadProduct } from "@/lib/server/runs";
import { GARMENT_REJECTED_REASON } from "@/lib/server/verdict";
import {
  ALL_MATCH,
  type TestEnv,
  VISITOR_A,
  insertAttempt,
  insertModel,
  insertProduct,
  insertRun,
  jpeg,
  jsonResponse,
  pickFor,
  png,
  setupEnv,
} from "./helpers";

const MODEL = "mdl_AAAAAAAAAAAA";
const RUN = "run_qqqqqqqqqqqq";
let env: TestEnv;
let queue: TryonQueue;
let personPhoto: Buffer;

beforeEach(async () => {
  env = setupEnv();
  queue = resetQueue({ backoffMs: 1 });
  personPhoto = await jpeg(400, 600);
  insertModel(MODEL, VISITOR_A, { file: personPhoto });
  env.clothsy.resultBytes = await png(400, 600);
  vi.mocked(pickPhotos)
    .mockReset()
    .mockImplementation(async (name: string, photos: Buffer[]) => ({
      photos: photos.map((_, index) => ({
        index,
        kind: "on_model" as const,
        plainBackground: true,
        singleGarment: true,
        wholeGarmentVisible: true,
      })),
      rankedIndexes: photos.map((_, i) => i),
      category: "top" as const,
      tryonTitle: `${name} in navy`,
    }));
  vi.mocked(checkResult)
    .mockReset()
    .mockResolvedValue({ attributes: ALL_MATCH as never, reason: "" });
});

function newRun(productIds: string[], runId = RUN) {
  insertRun(runId, MODEL, VISITOR_A);
  productIds.forEach((id, position) => insertProduct(runId, id, { position, stage: "queued" }));
}

/** Runs the queue steps until nothing is left in flight. */
async function drain(rounds = 12) {
  for (let i = 0; i < rounds; i++) {
    queue.pump();
    queue.pollDue(true);
    await queue.idle();
  }
}

function stages(runId = RUN) {
  return getDb().prepare("SELECT product_id, stage FROM run_products WHERE run_id = ? ORDER BY position").all(runId);
}

function attempt(productId: string, n = 1, runId = RUN) {
  return getDb().prepare("SELECT * FROM attempts WHERE run_id = ? AND product_id = ? AND attempt = ?").get(runId, productId, n) as Record<
    string,
    unknown
  >;
}

describe("try-on queue", () => {
  it("picks, tries on, stores the result byte for byte and checks it", async () => {
    newRun(["weekender", "ridge-jeans"]);
    await drain();
    expect(stages()).toEqual([
      { product_id: "weekender", stage: "done" },
      { product_id: "ridge-jeans", stage: "done" },
    ]);
    const a = attempt("weekender");
    expect(a.status).toBe("success");
    expect(a.verdict).toBe("ready");
    expect(a.result_file).toBe(`results/${RUN}/weekender-1.png`);
    expect(fs.readFileSync(path.join(env.dataDir, a.result_file as string)).equals(env.clothsy.resultBytes)).toBe(true);
    expect(typeof a.elapsed_ms).toBe("number");
    const product = loadProduct(RUN, "weekender")!;
    expect(product.enabled).toBe(true);
    expect(product.verdict).toBe("ready");
    expect(product.pick?.imageId).toBe("weekender-1");
    expect(getDb().prepare("SELECT finished_at FROM runs WHERE id = ?").get(RUN)).toMatchObject({ finished_at: expect.any(String) });
  });

  it("sends consent, the title from the pick and the attempt's Idempotency-Key", async () => {
    newRun(["weekender"]);
    await drain();
    expect(env.clothsy.creates).toHaveLength(1);
    const [create] = env.clothsy.creates;
    expect(create.key).toBe(`${RUN}-weekender-1`);
    expect(create.body.consent).toBe(true);
    expect(create.body.title).toBe(`${findProduct("weekender")!.name} in navy`);
    const body = JSON.stringify(create.body);
    expect(body).toContain("img_");
  });

  it("keeps at most 3 try-ons open at once", async () => {
    env.clothsy.onRetrieve = () => undefined; // every try-on stays pending
    newRun(["weekender", "ridge-jeans", "sunday-dot", "harbour-tee", "tidal-skirt"]);
    await drain(6);
    expect(env.clothsy.creates).toHaveLength(3);
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM attempts WHERE status = 'pending' AND started_at IS NULL").get()).toEqual({ n: 2 });
    env.clothsy.onRetrieve = undefined;
    await drain();
    expect(env.clothsy.creates).toHaveLength(5);
    expect(stages().every((s) => (s as { stage: string }).stage === "done")).toBe(true);
  });

  it("limits each kind of Clothsy call per minute with a token bucket", () => {
    expect([LIMITS.startsPerMinute, LIMITS.pollsPerMinute, LIMITS.uploadsPerMinute]).toEqual([12, 50, 25]);
    let now = 0;
    const bucket = new TokenBucket(12, () => now);
    for (let i = 0; i < 12; i++) expect(bucket.tryTake()).toBe(true);
    expect(bucket.tryTake()).toBe(false);
    expect(bucket.msUntilFree()).toBe(60_000);
    now = 60_001;
    expect(bucket.tryTake()).toBe(true);
  });

  it("retries a 429 with the same Idempotency-Key and starts only one try-on", async () => {
    env.clothsy.onCreate = (n) => (n <= 3 ? jsonResponse({ error: "Slow down", code: "RATE_LIMITED" }, 429, { "retry-after": "0" }) : undefined);
    newRun(["weekender"]);
    await drain();
    expect(env.clothsy.creates.length).toBeGreaterThanOrEqual(4);
    expect(new Set(env.clothsy.creates.map((c) => c.key))).toEqual(new Set([`${RUN}-weekender-1`]));
    expect(env.clothsy.tryons.size).toBe(1);
    expect(attempt("weekender").status).toBe("success");
  });

  it("marks a failed try-on so the product offers a tryon retry", async () => {
    env.clothsy.onRetrieve = () => ({ status: "failed", message: "Could not find the garment in the photo." });
    newRun(["weekender"]);
    await drain();
    const product = loadProduct(RUN, "weekender")!;
    expect(product.stage).toBe("failed");
    expect(product.failureMessage).toBe("Could not find the garment in the photo.");
    expect(product.retry).toEqual({ kind: "tryon", costsCredit: true });
  });

  it("fails every open product of the run with no retry on PERSON_PHOTO_REJECTED", async () => {
    env.clothsy.onCreate = () => jsonResponse({ error: "No person found", code: "PERSON_PHOTO_REJECTED" }, 422);
    newRun(["weekender", "ridge-jeans"]);
    await drain();
    for (const id of ["weekender", "ridge-jeans"]) {
      const product = loadProduct(RUN, id)!;
      expect(product.stage).toBe("failed");
      expect(product.retry).toBeNull();
    }
  });

  it("turns GARMENT_REJECTED into a verdict as if every attribute were a mismatch", async () => {
    env.clothsy.onCreate = (n) => (n === 1 ? jsonResponse({ error: "Bad garment", code: "GARMENT_REJECTED" }, 422) : undefined);
    newRun(["weekender"]);
    await drain(3);
    const product = loadProduct(RUN, "weekender")!;
    expect(product.stage).toBe("done");
    expect(product.verdict).toBe("fix_image");
    expect(product.reason).toBe(GARMENT_REJECTED_REASON);
    expect(product.retry).toEqual({ kind: "next_image", costsCredit: true });
  });

  it("pauses starts and fails waiting try-ons on INSUFFICIENT_CREDITS", async () => {
    env.clothsy.onRetrieve = () => undefined;
    env.clothsy.onCreate = (n) => (n >= 2 ? jsonResponse({ error: "No credits", code: "INSUFFICIENT_CREDITS" }, 402) : undefined);
    newRun(["weekender", "ridge-jeans", "sunday-dot", "harbour-tee", "tidal-skirt"]);
    await drain(6);
    expect(queue.paused).toBe(true);
    const failed = getDb().prepare("SELECT COUNT(*) AS n FROM run_products WHERE stage = 'failed' AND failed_step = 'credits'").get() as {
      n: number;
    };
    expect(failed.n).toBe(4);
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM attempts WHERE status = 'pending' AND started_at IS NULL").get()).toEqual({ n: 0 });
  });

  it("after a restart polls open try-ons again and never starts them twice", async () => {
    insertRun(RUN, MODEL, VISITOR_A);
    insertProduct(RUN, "weekender", { stage: "trying", pick: pickFor("weekender", ["weekender-1", "weekender-2"]) });
    insertAttempt(RUN, "weekender", 1, "weekender-1", { status: "pending", tryonId: "tr_1", elapsedMs: null, startedMsAgo: 30_000 });
    env.clothsy.tryons.set("tr_1", { id: "tr_1", key: `${RUN}-weekender-1`, body: {}, status: "pending", resultUrl: null });
    queue.recover();
    await drain();
    expect(env.clothsy.creates).toHaveLength(0);
    expect(attempt("weekender").status).toBe("success");
    expect(loadProduct(RUN, "weekender")!.stage).toBe("done");
  });

  it("re-sends a start that was in flight at the restart with the same Idempotency-Key", async () => {
    insertRun(RUN, MODEL, VISITOR_A);
    insertProduct(RUN, "weekender", { stage: "trying", pick: pickFor("weekender", ["weekender-1"]) });
    insertAttempt(RUN, "weekender", 1, "weekender-1", { status: "pending", elapsedMs: null, startedMsAgo: 5_000 });
    env.clothsy.tryons.set("tr_9", { id: "tr_9", key: `${RUN}-weekender-1`, body: {}, status: "pending", resultUrl: null });
    await drain();
    expect(env.clothsy.creates.map((c) => c.key)).toEqual([`${RUN}-weekender-1`]);
    expect(env.clothsy.tryons.size).toBe(1);
    expect(attempt("weekender").clothsy_tryon_id).toBe("tr_9");
  });

  it("uploads the person photo again when its Clothsy id has under 10 minutes left", async () => {
    getDb()
      .prepare("UPDATE models SET clothsy_image_id = 'img_old', clothsy_image_expires_at = ? WHERE id = ?")
      .run(new Date(Date.now() + 5 * 60_000).toISOString(), MODEL);
    getDb()
      .prepare("INSERT INTO garment_uploads (image_id, clothsy_image_id, expires_at) VALUES ('weekender-1', 'img_garment', ?)")
      .run(new Date(Date.now() + 2 * 3600_000).toISOString());
    newRun(["weekender"]);
    await drain();
    expect(env.clothsy.uploads.map((u) => u.filename)).toEqual([`${MODEL}.jpg`]);
    expect(JSON.stringify(env.clothsy.creates[0].body)).toContain("img_garment");
    expect(JSON.stringify(env.clothsy.creates[0].body)).not.toContain("img_old");
  });

  it("drops cached Clothsy image ids after another 4xx at start", async () => {
    env.clothsy.onCreate = () => jsonResponse({ error: "Unknown image", code: "INVALID_IMAGE_ID" }, 400);
    newRun(["weekender"]);
    await drain(4);
    expect(getDb().prepare("SELECT clothsy_image_id FROM models WHERE id = ?").get(MODEL)).toEqual({ clothsy_image_id: null });
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM garment_uploads").get()).toEqual({ n: 0 });
    expect(loadProduct(RUN, "weekender")!.retry).toEqual({ kind: "tryon", costsCredit: true });
  });

  it("gives a result identical to the person photo the unchanged verdict without calling OpenAI", async () => {
    env.clothsy.resultBytes = personPhoto;
    env.clothsy.resultType = "image/jpeg";
    newRun(["weekender"]);
    await drain();
    const product = loadProduct(RUN, "weekender")!;
    expect(product.verdict).toBe("fix_image");
    expect(product.reason).toBe("The try-on returned the photo unchanged");
    expect(checkResult).not.toHaveBeenCalled();
  });

  it("marks a failed pick with a pick retry", async () => {
    vi.mocked(pickPhotos).mockRejectedValueOnce(new Error("OpenAI down"));
    newRun(["weekender"]);
    await drain(2);
    const product = loadProduct(RUN, "weekender")!;
    expect(product.stage).toBe("failed");
    expect(product.retry).toEqual({ kind: "pick", costsCredit: false });
    expect(env.clothsy.creates).toHaveLength(0);
  });

  it("deletes expired visitor photos with their runs but keeps the pinned run", async () => {
    insertModel("mdl_OLDoldOLDold", VISITOR_A, { expiresInMs: -1000, file: personPhoto });
    insertRun("run_oooooooooooo", "mdl_OLDoldOLDold", VISITOR_A);
    insertModel("mdl_PINpinPINpin", VISITOR_A, { expiresInMs: -1000, file: personPhoto });
    insertRun("run_pppppppppppp", "mdl_PINpinPINpin", VISITOR_A, { pinned: true });
    cleanupExpired();
    expect(getDb().prepare("SELECT id FROM runs ORDER BY id").all()).toEqual([{ id: "run_pppppppppppp" }]);
    expect(fs.existsSync(path.join(env.dataDir, "models", "mdl_OLDoldOLDold.jpg"))).toBe(false);
    expect(fs.existsSync(path.join(env.dataDir, "models", "mdl_PINpinPINpin.jpg"))).toBe(true);
  });
});
