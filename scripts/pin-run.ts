// npm run pin -- <runId>
//
// Marks a finished owner run on the house model as the pinned run (the recorded run every
// visitor can open) and writes it into the seed, so a fresh deploy shows the same run:
//   seed/pinned-run.json                       the runs, run_products and attempts rows
//   seed/results/<productId>-<attempt>.<ext>   the result files, copied byte for byte
// Any other run loses its pinned flag. Reads DATA_DIR and SEED_DIR like the server.
// Plain better-sqlite3 and fs, so it runs with tsx outside Next.js.
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

function fail(message: string): never {
  console.error(`pin-run: ${message}`);
  process.exit(1);
}

const runId = process.argv[2];
if (!runId || !/^run_[0-9A-Za-z]{12}$/.test(runId)) fail("usage: npm run pin -- <runId>");

const dataDir = path.resolve(process.env.DATA_DIR?.trim() || "./data");
const seedDir = path.resolve(process.env.SEED_DIR?.trim() || "./seed");
const dbFile = path.join(dataDir, "app.db");
if (!fs.existsSync(dbFile)) fail(`no database at ${dbFile}`);

const db = new Database(dbFile);
type Row = Record<string, unknown>;
const run = db.prepare("SELECT * FROM runs WHERE id = ?").get(runId) as Row | undefined;
if (!run) fail(`run ${runId} not found`);
if (run.owner !== 1) fail("only an owner run can be pinned");
if (run.model_id !== "house") fail("only a run on the house model can be pinned; a visitor photo is never made public");
const open = db.prepare("SELECT COUNT(*) AS n FROM run_products WHERE run_id = ? AND stage NOT IN ('done', 'failed')").get(runId) as {
  n: number;
};
if (open.n > 0 || !run.finished_at) fail("the run is not finished yet");

const products = db.prepare("SELECT * FROM run_products WHERE run_id = ? ORDER BY position").all(runId) as Row[];
const attempts = db.prepare("SELECT * FROM attempts WHERE run_id = ? ORDER BY product_id, attempt").all(runId) as Row[];

const resultsDir = path.join(seedDir, "results");
fs.rmSync(resultsDir, { recursive: true, force: true });
fs.mkdirSync(resultsDir, { recursive: true });
for (const a of attempts) {
  if (typeof a.result_file !== "string") continue;
  const source = path.join(dataDir, a.result_file);
  if (!fs.existsSync(source)) fail(`result file ${a.result_file} is missing`);
  fs.copyFileSync(source, path.join(resultsDir, path.basename(a.result_file)));
}

db.prepare("UPDATE runs SET pinned = CASE WHEN id = ? THEN 1 ELSE 0 END").run(runId);
const seed = { run: { ...run, pinned: 1 }, products, attempts };
fs.writeFileSync(path.join(seedDir, "pinned-run.json"), JSON.stringify(seed, null, 2) + "\n");
db.close();

console.log(`pin-run: pinned ${runId} with ${products.length} products and ${attempts.length} attempts`);
console.log(`pin-run: wrote ${path.join(seedDir, "pinned-run.json")} and ${resultsDir}`);
