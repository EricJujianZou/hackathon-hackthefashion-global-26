import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/openai", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/server/openai")>();
  return { ...real, checkPersonPhoto: vi.fn(), pickPhotos: vi.fn(), checkResult: vi.fn() };
});

import { POST } from "@/app/api/runs/route";
import { getDb } from "@/lib/server/db";
import { type TestEnv, VISITOR_A, VISITOR_B, insertAttempt, insertModel, insertProduct, insertRun, request, setupEnv } from "./helpers";

let env: TestEnv;
const MODEL = "mdl_AAAAAAAAAAAA";

beforeEach(() => {
  env = setupEnv();
  insertModel(MODEL, VISITOR_A);
});

function start(json: unknown, opts: { visitor?: string; owner?: boolean } = { visitor: VISITOR_A }) {
  return POST(request("POST", "/api/runs", { ...opts, json }));
}

async function errorOf(res: Response) {
  return ((await res.json()) as { error: { code: string; message: string } }).error;
}

describe("POST /api/runs", () => {
  it("writes the run and its products in request order and returns 201 {runId}", async () => {
    const res = await start({ modelId: MODEL, productIds: ["ridge-jeans", "weekender", "sunday-dot"] });
    expect(res.status).toBe(201);
    const { runId } = (await res.json()) as { runId: string };
    expect(runId).toMatch(/^run_[0-9A-Za-z]{12}$/);
    const rows = getDb().prepare("SELECT product_id, position, stage FROM run_products WHERE run_id = ? ORDER BY position").all(runId);
    expect(rows).toEqual([
      { product_id: "ridge-jeans", position: 0, stage: "queued" },
      { product_id: "weekender", position: 1, stage: "queued" },
      { product_id: "sunday-dot", position: 2, stage: "queued" },
    ]);
    const run = getDb().prepare("SELECT visitor_id, owner, pinned FROM runs WHERE id = ?").get(runId);
    expect(run).toEqual({ visitor_id: VISITOR_A, owner: 0, pinned: 0 });
  });

  it("accepts the house model for any visitor", async () => {
    insertModel("house", null);
    const res = await start({ modelId: "house", productIds: ["weekender"] }, { visitor: VISITOR_B });
    expect(res.status).toBe(201);
  });

  it.each([
    ["no body", undefined, "Send a modelId and a list of productIds."],
    ["no modelId", { productIds: ["weekender"] }, "Send a modelId and a list of productIds."],
    ["an empty list", { modelId: MODEL, productIds: [] }, "Pick between 1 and 12 products."],
    ["13 ids", { modelId: MODEL, productIds: Array(13).fill("weekender") }, "Pick between 1 and 12 products."],
    ["an unknown id", { modelId: MODEL, productIds: ["weekender", "nope"] }, "Pick between 1 and 12 products."],
    ["a duplicate", { modelId: MODEL, productIds: ["weekender", "weekender"] }, "Pick between 1 and 12 products."],
    ["a list that is not an array", { modelId: MODEL, productIds: "weekender" }, "Pick between 1 and 12 products."],
  ])("refuses %s with 400 bad_request", async (_label, json, message) => {
    const res = await start(json);
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toEqual({ code: "bad_request", message });
  });

  it("refuses invalid JSON with 400", async () => {
    const res = await POST(
      request("POST", "/api/runs", { visitor: VISITOR_A, body: "{oops", headers: { "content-type": "application/json" } }),
    );
    expect(res.status).toBe(400);
  });

  it("gives 404 for an expired photo", async () => {
    insertModel("mdl_EXPIREDexpir", VISITOR_A, { expiresInMs: -1000 });
    const res = await start({ modelId: "mdl_EXPIREDexpir", productIds: ["weekender"] });
    expect(res.status).toBe(404);
    expect(await errorOf(res)).toEqual({ code: "not_found", message: "That photo has expired. Add it again." });
  });

  it("gives 404 for another visitor's photo and for an unknown id", async () => {
    expect((await start({ modelId: MODEL, productIds: ["weekender"] }, { visitor: VISITOR_B })).status).toBe(404);
    expect((await start({ modelId: "mdl_UNKNOWNunkno", productIds: ["weekender"] })).status).toBe(404);
  });

  it("gives 403 visitor_limit when the list is longer than what is left", async () => {
    insertRun("run_aaaaaaaaaaaa", MODEL, VISITOR_A);
    insertProduct("run_aaaaaaaaaaaa", "weekender", { stage: "trying" });
    insertAttempt("run_aaaaaaaaaaaa", "weekender", 1, "weekender-1", { status: "pending" });
    insertProduct("run_aaaaaaaaaaaa", "sunday-dot", { position: 1, stage: "queued" });
    const res = await start({ modelId: MODEL, productIds: ["harbour-tee", "tidal-skirt", "city-trench"] });
    expect(res.status).toBe(403);
    expect(await errorOf(res)).toEqual({ code: "visitor_limit", message: "You can start 2 more try-ons today." });
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM runs").get()).toEqual({ n: 1 });
  });

  it("gives 503 credits_low at the credit floor", async () => {
    env.clothsy.credits = 5;
    const res = await start({ modelId: MODEL, productIds: ["weekender"] });
    expect(res.status).toBe(503);
    expect(await errorOf(res)).toEqual({ code: "credits_low", message: "Live try-ons are paused. Open the recorded run instead." });
  });

  it("gives 503 daily_limit at the daily cap", async () => {
    process.env.LIVE_TRYONS_PER_DAY = "1";
    insertModel("mdl_BBBBBBBBBBBB", VISITOR_B);
    insertRun("run_bbbbbbbbbbbb", "mdl_BBBBBBBBBBBB", VISITOR_B);
    insertProduct("run_bbbbbbbbbbbb", "weekender", { stage: "queued" });
    const res = await start({ modelId: MODEL, productIds: ["weekender"] });
    expect(res.status).toBe(503);
    expect((await errorOf(res)).code).toBe("daily_limit");
  });

  it("gives 503 no_key without CLOTHSY_API_KEY", async () => {
    setupEnv({ key: false });
    insertModel(MODEL, VISITOR_A);
    const res = await start({ modelId: MODEL, productIds: ["weekender"] });
    expect(res.status).toBe(503);
    expect(await errorOf(res)).toEqual({ code: "no_key", message: "Live try-ons are off. Open the recorded run instead." });
  });

  it("lets the owner start 12 and marks the run as an owner run", async () => {
    insertModel("house", null);
    const all = ["weekender", "sunday-dot", "harbour-tee", "marlow-cardigan", "tidal-skirt", "veil-blouse", "city-trench",
      "ridge-jeans", "picnic-gingham", "alpine-puffer", "coast-linen", "rosa-slip"];
    const res = await start({ modelId: "house", productIds: all }, { visitor: VISITOR_A, owner: true });
    expect(res.status).toBe(201);
    const { runId } = (await res.json()) as { runId: string };
    expect(getDb().prepare("SELECT owner FROM runs WHERE id = ?").get(runId)).toEqual({ owner: 1 });
  });
});
