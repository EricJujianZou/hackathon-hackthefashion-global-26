import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/openai", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/server/openai")>();
  return { ...real, checkPersonPhoto: vi.fn(), pickPhotos: vi.fn(), checkResult: vi.fn() };
});

import { GET as getRun } from "@/app/api/runs/[id]/route";
import { PATCH } from "@/app/api/runs/[id]/products/[productId]/route";
import { POST as retry } from "@/app/api/runs/[id]/products/[productId]/retry/route";
import { getDb } from "@/lib/server/db";
import type { Run, RunProduct } from "@/lib/types";
import {
  ALL_MATCH,
  type TestEnv,
  VISITOR_A,
  VISITOR_B,
  insertAttempt,
  insertModel,
  insertProduct,
  insertRun,
  params,
  pickFor,
  request,
  setupEnv,
} from "./helpers";

const MODEL = "mdl_AAAAAAAAAAAA";
const RUN = "run_rrrrrrrrrrrr";
const PINNED = "run_Pn4dRc2026aa";
const WEEKENDER = ["weekender-1", "weekender-2", "weekender-3"];
let env: TestEnv;

beforeEach(() => {
  env = setupEnv();
  insertModel(MODEL, VISITOR_A);
  insertModel("house", null);
  insertRun(RUN, MODEL, VISITOR_A);
  insertRun(PINNED, "house", VISITOR_B, { owner: true, pinned: true, finished: true });
});

type Who = { visitor?: string; owner?: boolean };
const A: Who = { visitor: VISITOR_A };

async function fetchRun(id: string, who: Who = A) {
  return getRun(request("GET", `/api/runs/${id}`, who), params({ id }));
}

function postRetry(runId: string, productId: string, who: Who = A, json?: unknown) {
  return retry(request("POST", `/api/runs/${runId}/products/${productId}/retry`, { ...who, json }), params({ id: runId, productId }));
}

function patch(runId: string, productId: string, json: unknown, who: Who = A) {
  return PATCH(request("PATCH", `/api/runs/${runId}/products/${productId}`, { ...who, json }), params({ id: runId, productId }));
}

async function codeOf(res: Response) {
  return ((await res.json()) as { error: { code: string } }).error.code;
}

/** A finished product with one checked attempt. */
function checked(runId: string, productId: string, verdict: string, used: string[] = ["weekender-1"], enabled = false) {
  insertProduct(runId, productId, { stage: "done", pick: pickFor(productId, WEEKENDER), enabled });
  used.forEach((imageId, i) =>
    insertAttempt(runId, productId, i + 1, imageId, {
      verdict,
      reason: verdict === "ready" ? null : "Stripes missing",
      attributes: ALL_MATCH,
      resultFile: `results/${runId}/${productId}-${i + 1}.png`,
    }),
  );
}

describe("GET /api/runs/{id}", () => {
  it("returns the Run shape with products in request order", async () => {
    checked(RUN, "weekender", "ready", ["weekender-1"], true);
    insertProduct(RUN, "ridge-jeans", { position: 1, stage: "queued" });
    const res = await fetchRun(RUN);
    expect(res.status).toBe(200);
    expect(res.headers.get("x-stub")).toBeNull();
    const run = (await res.json()) as Run;
    expect(run).toMatchObject({ id: RUN, status: "running", pinned: false, editable: true, finishedAt: null });
    expect(run.model).toMatchObject({ id: MODEL, kind: "visitor", url: `/api/files/models/${MODEL}.jpg` });
    expect(typeof run.serverTime).toBe("string");
    expect(run.products.map((p) => p.productId)).toEqual(["weekender", "ridge-jeans"]);
    const [w, r] = run.products;
    expect(w).toMatchObject({ stage: "done", verdict: "ready", reason: null, enabled: true, retry: null, failureMessage: null });
    expect(w.name).toBeTruthy();
    expect(w.mainImageUrl).toBe("/catalog/weekender-1.jpg");
    expect(w.attempts[0]).toMatchObject({
      attempt: 1,
      imageId: "weekender-1",
      status: "success",
      resultUrl: `/api/files/results/${RUN}/weekender-1.png`,
      verdict: "ready",
    });
    expect(w.attempts[0].attributes).toHaveLength(6);
    expect(r).toMatchObject({ stage: "queued", pick: null, attempts: [], verdict: null, enabled: false });
  });

  it("gives another visitor 404", async () => {
    const res = await fetchRun(RUN, { visitor: VISITOR_B });
    expect(res.status).toBe(404);
    expect(await codeOf(res)).toBe("not_found");
  });

  it("gives 404 for an unknown or malformed id", async () => {
    expect((await fetchRun("run_unknownunkn")).status).toBe(404);
    expect((await fetchRun("../etc")).status).toBe(404);
  });

  it("shows the pinned run to anyone with editable false, and editable for the owner", async () => {
    const res = await fetchRun(PINNED, { visitor: VISITOR_A });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: PINNED, pinned: true, editable: false, status: "done" });
    const owner = await fetchRun(PINNED, { visitor: VISITOR_A, owner: true });
    expect(await owner.json()).toMatchObject({ editable: true });
  });
});

describe("POST /api/runs/{id}/products/{productId}/retry", () => {
  it("pick: queues the pick again with no credit check", async () => {
    insertProduct(RUN, "weekender", { stage: "failed", failedStep: "pick", failureMessage: "x" });
    env.clothsy.credits = 0;
    const res = await postRetry(RUN, "weekender");
    expect(res.status).toBe(202);
    const { product } = (await res.json()) as { product: RunProduct };
    expect(product).toMatchObject({ stage: "queued", failureMessage: null, retry: null });
  });

  it("check: checks the stored result again with no credit check", async () => {
    insertProduct(RUN, "weekender", { stage: "failed", failedStep: "check", pick: pickFor("weekender", WEEKENDER) });
    insertAttempt(RUN, "weekender", 1, "weekender-1", { resultFile: `results/${RUN}/weekender-1.png` });
    env.clothsy.credits = 0;
    const res = await postRetry(RUN, "weekender");
    expect(res.status).toBe(202);
    expect(((await res.json()) as { product: RunProduct }).product.stage).toBe("checking");
  });

  it("tryon: adds attempt 2 with the same photo", async () => {
    insertProduct(RUN, "weekender", { stage: "failed", failedStep: "tryon", pick: pickFor("weekender", WEEKENDER) });
    insertAttempt(RUN, "weekender", 1, "weekender-2", { status: "failed", failureMessage: "Clothsy failed" });
    const res = await postRetry(RUN, "weekender");
    expect(res.status).toBe(202);
    const { product } = (await res.json()) as { product: RunProduct };
    expect(product.stage).toBe("waiting");
    expect(product.attempts.map((a) => [a.attempt, a.imageId, a.status])).toEqual([
      [1, "weekender-2", "failed"],
      [2, "weekender-2", "pending"],
    ]);
  });

  it("next_image: adds an attempt with the next unused photo, or the one asked for", async () => {
    checked(RUN, "weekender", "fix_image");
    const res = await postRetry(RUN, "weekender");
    expect(res.status).toBe(202);
    const { product } = (await res.json()) as { product: RunProduct };
    expect(product.attempts[1]).toMatchObject({ attempt: 2, imageId: "weekender-2", status: "pending" });

    checked(RUN, "sunday-dot", "fix_image");
    getDb().prepare("UPDATE run_products SET pick_json = ? WHERE product_id = 'sunday-dot'").run(
      JSON.stringify(pickFor("sunday-dot", ["weekender-1", "weekender-2", "weekender-3"])),
    );
    const chosen = await postRetry(RUN, "sunday-dot", A, { imageId: "weekender-3" });
    expect(chosen.status).toBe(202);
    expect(((await chosen.json()) as { product: RunProduct }).product.attempts[1].imageId).toBe("weekender-3");
  });

  it("gives 409 no_image_left for a photo already used or not ranked", async () => {
    checked(RUN, "weekender", "fix_image");
    const res = await postRetry(RUN, "weekender", A, { imageId: "weekender-1" });
    expect(res.status).toBe(409);
    expect(await codeOf(res)).toBe("no_image_left");
  });

  it("gives 409 no_retry for a ready product and for a second press", async () => {
    checked(RUN, "weekender", "ready");
    const res = await postRetry(RUN, "weekender");
    expect(res.status).toBe(409);
    expect(await codeOf(res)).toBe("no_retry");

    insertProduct(RUN, "ridge-jeans", { stage: "failed", failedStep: "pick" });
    expect((await postRetry(RUN, "ridge-jeans")).status).toBe(202);
    expect((await postRetry(RUN, "ridge-jeans")).status).toBe(409);
  });

  it("gives 409 no_retry for person and credit failures", async () => {
    insertProduct(RUN, "weekender", { stage: "failed", failedStep: "person" });
    insertProduct(RUN, "ridge-jeans", { position: 1, stage: "failed", failedStep: "credits" });
    expect(await codeOf(await postRetry(RUN, "weekender"))).toBe("no_retry");
    expect(await codeOf(await postRetry(RUN, "ridge-jeans"))).toBe("no_retry");
  });

  it("gives 403 pinned_run to a visitor on the pinned run and lets the owner retry", async () => {
    checked(PINNED, "weekender", "fix_image");
    const res = await postRetry(PINNED, "weekender", { visitor: VISITOR_A });
    expect(res.status).toBe(403);
    expect(await codeOf(res)).toBe("pinned_run");
    expect((await postRetry(PINNED, "weekender", { visitor: VISITOR_A, owner: true })).status).toBe(202);
  });

  it("gives 403 forbidden on a house-model run another visitor started", async () => {
    insertRun("run_hhhhhhhhhhhh", "house", VISITOR_B);
    insertProduct("run_hhhhhhhhhhhh", "weekender", { stage: "failed", failedStep: "pick" });
    const res = await postRetry("run_hhhhhhhhhhhh", "weekender");
    expect(res.status).toBe(403);
    expect(await codeOf(res)).toBe("forbidden");
  });

  it("gives 404 for a product not in the run", async () => {
    const res = await postRetry(RUN, "rosa-slip");
    expect(res.status).toBe(404);
    expect(await codeOf(res)).toBe("not_found");
  });

  it("checks the allowance only for retries that cost a credit", async () => {
    process.env.LIVE_TRYONS_PER_VISITOR = "1";
    checked(RUN, "weekender", "fix_image"); // attempt 1 counts as one started try-on
    const res = await postRetry(RUN, "weekender");
    expect(res.status).toBe(403);
    expect(await codeOf(res)).toBe("visitor_limit");
    insertProduct(RUN, "ridge-jeans", { position: 1, stage: "failed", failedStep: "pick" });
    expect((await postRetry(RUN, "ridge-jeans")).status).toBe(202);
  });

  it("refuses a body with a non-string imageId", async () => {
    checked(RUN, "weekender", "fix_image");
    const res = await postRetry(RUN, "weekender", A, { imageId: 3 });
    expect(res.status).toBe(400);
  });
});

describe("PATCH /api/runs/{id}/products/{productId}", () => {
  it("toggles enabled on a finished product", async () => {
    checked(RUN, "weekender", "fix_image");
    const on = await patch(RUN, "weekender", { enabled: true });
    expect(on.status).toBe(200);
    expect(((await on.json()) as { product: RunProduct }).product.enabled).toBe(true);
    const off = await patch(RUN, "weekender", { enabled: false });
    expect(((await off.json()) as { product: RunProduct }).product.enabled).toBe(false);
  });

  it("gives 409 not_finished before the product is done", async () => {
    insertProduct(RUN, "weekender", { stage: "trying" });
    const res = await patch(RUN, "weekender", { enabled: true });
    expect(res.status).toBe(409);
    expect(await codeOf(res)).toBe("not_finished");
  });

  it("gives 400 when enabled is not a boolean", async () => {
    checked(RUN, "weekender", "ready");
    const res = await patch(RUN, "weekender", { enabled: "yes" });
    expect(res.status).toBe(400);
  });

  it("gives 403 pinned_run to a visitor on the pinned run", async () => {
    checked(PINNED, "weekender", "ready");
    const res = await patch(PINNED, "weekender", { enabled: false }, { visitor: VISITOR_B });
    expect(res.status).toBe(403);
    expect(await codeOf(res)).toBe("pinned_run");
  });

  it("gives another visitor 404 on a visitor-photo run", async () => {
    checked(RUN, "weekender", "ready");
    const res = await patch(RUN, "weekender", { enabled: false }, { visitor: VISITOR_B });
    expect(res.status).toBe(404);
  });
});
