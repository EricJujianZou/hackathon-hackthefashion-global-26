import "server-only";
import fs from "node:fs";
import path from "node:path";
import { config } from "./config";
import { getDb, nowIso } from "./db";
import { dataPath, modelRel, normaliseUpload, writeData } from "./files";
import { RUN_ID_RE } from "./ids";

// Seed data, applied at boot by instrumentation.ts. Every step is idempotent and needs no
// Clothsy key:
//   seed/house-model.jpg + seed/house-model.json {"consentAt": "..."} -> the `house` models row
//   seed/pinned-run.json + seed/results/<productId>-<attempt>.<ext>   -> the pinned run
// pinned-run.json is written by `scripts/pin-run.ts` and holds the rows of one finished owner
// run on the house model (a visitor photo is never made public this way):
//   { "run": RunRow, "products": RunProductRow[], "attempts": AttemptRow[] }

type Row = Record<string, unknown>;

export interface PinnedRunSeed {
  run: Row;
  products: Row[];
  attempts: Row[];
}

export interface SeedResult {
  houseModel: "created" | "present" | "no_photo" | "no_consent";
  pinnedRun: "created" | "pinned_existing" | "present" | "no_file" | "invalid" | "no_house_model";
}

function log(message: string): void {
  console.log(`[seed] ${message}`);
}

function columns(table: string): string[] {
  return (getDb().prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
}

function insertRow(table: string, row: Row): void {
  const cols = columns(table).filter((c) => c in row);
  const values = cols.map((c) => {
    const v = row[c];
    if (typeof v === "boolean") return v ? 1 : 0;
    return v === undefined ? null : v;
  });
  getDb()
    .prepare(`INSERT OR IGNORE INTO ${table} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`)
    .run(...values);
}

export async function seedHouseModel(): Promise<SeedResult["houseModel"]> {
  const db = getDb();
  if (db.prepare("SELECT 1 FROM models WHERE id = 'house'").get()) return "present";
  const photo = path.join(config.seedDir(), "house-model.jpg");
  if (!fs.existsSync(photo)) return "no_photo";

  let consentAt: string | null = null;
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(config.seedDir(), "house-model.json"), "utf8")) as {
      consentAt?: unknown;
    };
    if (typeof meta.consentAt === "string" && !Number.isNaN(Date.parse(meta.consentAt))) {
      consentAt = new Date(meta.consentAt).toISOString();
    }
  } catch {
    consentAt = null;
  }
  if (!consentAt) {
    log("house model has no consent record");
    return "no_consent";
  }

  const jpeg = await normaliseUpload(fs.readFileSync(photo));
  const rel = modelRel("house");
  writeData(rel, jpeg);
  db.prepare(
    `INSERT OR IGNORE INTO models (id, kind, file, visitor_id, consent_at, created_at, expires_at)
     VALUES ('house', 'house', ?, NULL, ?, ?, NULL)`,
  ).run(rel, consentAt, nowIso());
  log("house model created");
  return "created";
}

function readPinnedSeed(): PinnedRunSeed | null | "invalid" {
  const file = path.join(config.seedDir(), "pinned-run.json");
  if (!fs.existsSync(file)) return null;
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf8")) as PinnedRunSeed;
    if (
      !data?.run ||
      !Array.isArray(data.products) ||
      !Array.isArray(data.attempts) ||
      typeof data.run.id !== "string" ||
      !RUN_ID_RE.test(data.run.id) ||
      data.run.model_id !== "house"
    ) {
      return "invalid";
    }
    return data;
  } catch {
    return "invalid";
  }
}

/** Copies seed/results/<productId>-<attempt>.<ext> to each attempt's result_file when it is missing. */
function copyResults(seed: PinnedRunSeed): void {
  for (const a of seed.attempts) {
    const rel = a.result_file;
    if (typeof rel !== "string" || !rel.startsWith(`results/${String(seed.run.id)}/`)) continue;
    const target = dataPath(rel);
    if (fs.existsSync(target)) continue;
    const source = path.join(config.seedDir(), "results", path.basename(rel));
    if (!fs.existsSync(source)) {
      log(`missing seed result ${path.basename(rel)}`);
      continue;
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(source, target);
  }
}

export function seedPinnedRun(): SeedResult["pinnedRun"] {
  const db = getDb();
  const seed = readPinnedSeed();
  const pinned = db.prepare("SELECT id FROM runs WHERE pinned = 1 LIMIT 1").get() as { id: string } | undefined;
  if (pinned) {
    if (seed && seed !== "invalid" && seed.run.id === pinned.id) copyResults(seed);
    return "present";
  }
  if (seed === null) return "no_file";
  if (seed === "invalid") {
    log("seed/pinned-run.json is not a valid pinned run");
    return "invalid";
  }

  const runId = String(seed.run.id);
  if (db.prepare("SELECT 1 FROM runs WHERE id = ?").get(runId)) {
    db.prepare("UPDATE runs SET pinned = CASE WHEN id = ? THEN 1 ELSE 0 END").run(runId);
    copyResults(seed);
    log(`pinned existing run ${runId}`);
    return "pinned_existing";
  }
  if (!db.prepare("SELECT 1 FROM models WHERE id = 'house'").get()) {
    log("pinned run needs the house model, which is not seeded");
    return "no_house_model";
  }

  db.transaction(() => {
    insertRow("runs", { ...seed.run, pinned: 1 });
    for (const p of seed.products) insertRow("run_products", { ...p, run_id: runId });
    for (const a of seed.attempts) insertRow("attempts", { ...a, run_id: runId });
  })();
  copyResults(seed);
  log(`pinned run ${runId} created`);
  return "created";
}

/** Runs every seed step. Errors are logged, never thrown, so the server still starts. */
export async function runSeed(): Promise<SeedResult | null> {
  try {
    const houseModel = await seedHouseModel();
    const pinnedRun = seedPinnedRun();
    return { houseModel, pinnedRun };
  } catch (err) {
    log(`seed failed: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}
