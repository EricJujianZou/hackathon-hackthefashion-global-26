import { beforeEach, describe, expect, it } from "vitest";
import { GET } from "@/app/api/catalog/route";
import type { CatalogResponse } from "@/lib/types";
import {
  OWNER_TOKEN,
  VISITOR_A,
  VISITOR_B,
  type TestEnv,
  insertAttempt,
  insertModel,
  insertProduct,
  insertRun,
  request,
  setupEnv,
} from "./helpers";

let env: TestEnv;
beforeEach(() => {
  env = setupEnv();
});

function startedTryons(runId: string, visitor: string, count: number, opts: { owner?: boolean } = {}) {
  insertModel(`mdl_${runId.slice(4)}`, visitor);
  insertRun(runId, `mdl_${runId.slice(4)}`, visitor, opts);
  for (let i = 0; i < count; i++) {
    insertProduct(runId, `p${i}`, { position: i, stage: "trying" });
    insertAttempt(runId, `p${i}`, 1, "weekender-1", { status: "pending" });
  }
}

async function catalog(path = "/api/catalog", opts: { visitor?: string; owner?: boolean } = {}) {
  const res = await GET(request("GET", path, opts));
  return { res, body: (await res.json()) as CatalogResponse };
}

describe("GET /api/catalog", () => {
  it("returns the 12 products, no house model and no pinned run, and sets pf_visitor", async () => {
    const { res, body } = await catalog();
    expect(res.status).toBe(200);
    expect(body.products).toHaveLength(12);
    expect(body.products[0].images[0]).toMatchObject({ position: 0, url: expect.stringMatching(/^\/catalog\/.+\.jpg$/) });
    expect(body.houseModel).toBeNull();
    expect(body.pinnedRunId).toBeNull();
    expect(res.headers.get("set-cookie")).toMatch(/pf_visitor=[0-9a-f]{32}/);
    expect(res.headers.get("x-stub")).toBeNull();
  });

  it("gives a new visitor 4 live try-ons", async () => {
    const { body } = await catalog("/api/catalog", { visitor: VISITOR_A });
    expect(body.live).toEqual({ allowed: true, remaining: 4, owner: false, reason: null });
  });

  it("gives 1 left after 3 started", async () => {
    startedTryons("run_aaaaaaaaaaaa", VISITOR_A, 3);
    const { body } = await catalog("/api/catalog", { visitor: VISITOR_A });
    expect(body.live).toEqual({ allowed: true, remaining: 1, owner: false, reason: null });
  });

  it("blocks a visitor after 4 with visitor_limit", async () => {
    startedTryons("run_aaaaaaaaaaaa", VISITOR_A, 4);
    const { body } = await catalog("/api/catalog", { visitor: VISITOR_A });
    expect(body.live).toMatchObject({ allowed: false, remaining: 0, reason: "visitor_limit" });
  });

  it("blocks everyone at the daily cap", async () => {
    process.env.LIVE_TRYONS_PER_DAY = "3";
    startedTryons("run_bbbbbbbbbbbb", VISITOR_B, 3);
    const { body } = await catalog("/api/catalog", { visitor: VISITOR_A });
    expect(body.live).toMatchObject({ allowed: false, reason: "daily_limit" });
  });

  it("does not count owner runs against the caps", async () => {
    startedTryons("run_bbbbbbbbbbbb", VISITOR_A, 4, { owner: true });
    const { body } = await catalog("/api/catalog", { visitor: VISITOR_A });
    expect(body.live.remaining).toBe(4);
  });

  it("blocks with credits_low at the credit floor", async () => {
    env.clothsy.credits = 5;
    const { body } = await catalog("/api/catalog", { visitor: VISITOR_A });
    expect(body.live).toMatchObject({ allowed: false, reason: "credits_low" });
  });

  it("blocks with no_key when CLOTHSY_API_KEY is missing", async () => {
    env = setupEnv({ key: false });
    const { res, body } = await catalog("/api/catalog", { visitor: VISITOR_A });
    expect(res.status).toBe(200);
    expect(body.live).toMatchObject({ allowed: false, remaining: 0, reason: "no_key" });
    expect(env.clothsy.calls).toEqual([]);
  });

  it("lets the owner cookie skip the visitor and daily caps", async () => {
    startedTryons("run_aaaaaaaaaaaa", VISITOR_A, 4);
    const { body } = await catalog("/api/catalog", { visitor: VISITOR_A, owner: true });
    expect(body.live).toEqual({ allowed: true, remaining: 95, owner: true, reason: null });
  });

  it("sets pf_owner for a matching ?owner= and not for a wrong one", async () => {
    const good = await catalog(`/api/catalog?owner=${OWNER_TOKEN}`, { visitor: VISITOR_A });
    expect(good.res.headers.get("set-cookie")).toMatch(/pf_owner=/);
    expect(good.body.live.owner).toBe(true);
    const bad = await catalog("/api/catalog?owner=wrong-token", { visitor: VISITOR_A });
    expect(bad.res.headers.get("set-cookie") ?? "").not.toMatch(/pf_owner=/);
    expect(bad.body.live.owner).toBe(false);
  });

  it("returns the house model and the pinned run when they exist", async () => {
    insertModel("house", null);
    insertRun("run_Pn4dRc2026aa", "house", VISITOR_B, { owner: true, pinned: true, finished: true });
    const { body } = await catalog();
    expect(body.houseModel).toMatchObject({ id: "house", kind: "house", url: "/api/files/models/house.jpg", expiresAt: null });
    expect(body.pinnedRunId).toBe("run_Pn4dRc2026aa");
  });
});
