import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import { GET as getRun } from "@/app/api/runs/[id]/route";
import { closeDb, getDb } from "@/lib/server/db";
import { runSeed, seedHouseModel, seedPinnedRun } from "@/lib/server/seed";
import {
  type TestEnv,
  VISITOR_A,
  VISITOR_B,
  insertAttempt,
  insertModel,
  insertProduct,
  insertRun,
  jpeg,
  params,
  pickFor,
  png,
  request,
  setupEnv,
} from "./helpers";

const PINNED = "run_Pn4dRc2026aa";
let env: TestEnv;

beforeEach(() => {
  env = setupEnv();
});

async function writeHousePhoto(withConsent: boolean) {
  fs.writeFileSync(path.join(env.seedDir, "house-model.jpg"), await jpeg(2000, 3000));
  if (withConsent) fs.writeFileSync(path.join(env.seedDir, "house-model.json"), JSON.stringify({ consentAt: "2026-12-14T18:20:00.000Z" }));
}

/** A finished owner run on the house model with one stored result. */
async function finishedOwnerRun(runId: string, resultBytes: Buffer) {
  insertRun(runId, "house", VISITOR_B, { owner: true, finished: true });
  insertProduct(runId, "weekender", { stage: "done", pick: pickFor("weekender", ["weekender-1", "weekender-2"]), enabled: true });
  insertAttempt(runId, "weekender", 1, "weekender-1", {
    verdict: "ready",
    resultFile: `results/${runId}/weekender-1.png`,
    resultBytes,
  });
}

describe("seed", () => {
  it("does nothing without seed files", async () => {
    expect(await runSeed()).toEqual({ houseModel: "no_photo", pinnedRun: "no_file" });
  });

  it("creates no house model when the consent record is missing", async () => {
    await writeHousePhoto(false);
    expect(await seedHouseModel()).toBe("no_consent");
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM models").get()).toEqual({ n: 0 });
  });

  it("creates the house model once, as a JPEG at most 1600 px, with the consent date", async () => {
    await writeHousePhoto(true);
    expect(await seedHouseModel()).toBe("created");
    expect(await seedHouseModel()).toBe("present");
    const row = getDb().prepare("SELECT * FROM models WHERE id = 'house'").get() as Record<string, unknown>;
    expect(row).toMatchObject({ kind: "house", file: "models/house.jpg", visitor_id: null, expires_at: null, consent_at: "2026-12-14T18:20:00.000Z" });
    const meta = await sharp(fs.readFileSync(path.join(env.dataDir, "models", "house.jpg"))).metadata();
    expect(meta.format).toBe("jpeg");
    expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBe(1600);
  });

  it("pins a run with scripts/pin-run.ts and seeds it into a fresh database byte for byte", async () => {
    insertModel("house", null, { file: await jpeg(60, 90) });
    const resultBytes = await png(60, 90);
    await finishedOwnerRun(PINNED, resultBytes);

    const out = execFileSync(path.resolve("node_modules/.bin/tsx"), ["scripts/pin-run.ts", PINNED], {
      env: { ...process.env, DATA_DIR: env.dataDir, SEED_DIR: env.seedDir },
      encoding: "utf8",
    });
    expect(out).toContain(`pinned ${PINNED}`);
    expect(fs.existsSync(path.join(env.seedDir, "pinned-run.json"))).toBe(true);
    expect(fs.readFileSync(path.join(env.seedDir, "results", "weekender-1.png")).equals(resultBytes)).toBe(true);

    // a fresh deploy: new data folder, same seed folder
    const fresh = path.join(path.dirname(env.dataDir), "data-fresh");
    closeDb();
    process.env.DATA_DIR = fresh;
    await writeHousePhoto(true);
    expect(await runSeed()).toEqual({ houseModel: "created", pinnedRun: "created" });
    expect(await runSeed()).toEqual({ houseModel: "present", pinnedRun: "present" });
    expect(fs.readFileSync(path.join(fresh, "results", PINNED, "weekender-1.png")).equals(resultBytes)).toBe(true);

    const res = await getRun(request("GET", `/api/runs/${PINNED}`, { visitor: VISITOR_A }), params({ id: PINNED }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: PINNED, pinned: true, editable: false, status: "done" });
  });

  it("refuses to pin a run on a visitor photo or a run that is not finished", async () => {
    insertModel("mdl_AAAAAAAAAAAA", VISITOR_A);
    insertRun("run_vvvvvvvvvvvv", "mdl_AAAAAAAAAAAA", VISITOR_A, { owner: true, finished: true });
    insertModel("house", null);
    insertRun("run_uuuuuuuuuuuu", "house", VISITOR_A, { owner: true });
    insertProduct("run_uuuuuuuuuuuu", "weekender", { stage: "trying" });
    for (const id of ["run_vvvvvvvvvvvv", "run_uuuuuuuuuuuu"]) {
      expect(() =>
        execFileSync(path.resolve("node_modules/.bin/tsx"), ["scripts/pin-run.ts", id], {
          env: { ...process.env, DATA_DIR: env.dataDir, SEED_DIR: env.seedDir },
          stdio: "pipe",
        }),
      ).toThrow();
    }
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM runs WHERE pinned = 1").get()).toEqual({ n: 0 });
  });

  it("pins an existing copy of the seeded run instead of inserting it twice", async () => {
    insertModel("house", null);
    await finishedOwnerRun(PINNED, await png(10, 10));
    fs.writeFileSync(
      path.join(env.seedDir, "pinned-run.json"),
      JSON.stringify({ run: { id: PINNED, model_id: "house" }, products: [], attempts: [] }),
    );
    expect(seedPinnedRun()).toBe("pinned_existing");
    expect(getDb().prepare("SELECT pinned FROM runs WHERE id = ?").get(PINNED)).toEqual({ pinned: 1 });
  });

  it("ignores a pinned-run.json that is not on the house model", () => {
    fs.writeFileSync(path.join(env.seedDir, "pinned-run.json"), JSON.stringify({ run: { id: PINNED, model_id: "mdl_AAAAAAAAAAAA" }, products: [], attempts: [] }));
    expect(seedPinnedRun()).toBe("invalid");
  });
});
