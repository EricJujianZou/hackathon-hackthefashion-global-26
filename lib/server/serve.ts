import "server-only";
import fs from "node:fs";
import { getDb } from "./db";
import { ApiFailure, MESSAGES } from "./errors";
import { CONTENT_TYPES, dataPath } from "./files";
import { RUN_ID_RE } from "./ids";
import { canView, getModel, getRunRow } from "./runs";
import type { Visitor } from "./visitor";

// GET /api/files/{path}: only two forms are served from DATA_DIR,
//   models/<modelId>.jpg
//   results/<runId>/<productId>-<attempt>.<jpg|png|webp>
// The house model and the pinned run's files are public; a visitor photo and the results of a
// run on it only reach the visitor who uploaded it. Anything else is the same 404.

const MODEL_FILE_RE = /^(house|mdl_[0-9A-Za-z]{12})\.jpg$/;
const RESULT_FILE_RE = /^([a-z0-9][a-z0-9-]{0,63})-(\d{1,4})\.(jpg|png|webp)$/;
const notFound = () => new ApiFailure(404, "not_found", MESSAGES.fileNotFound);

export interface ServedFile {
  bytes: Buffer;
  contentType: string;
}

function modelVisible(modelId: string, visitorId: string): boolean {
  const model = getModel(modelId);
  if (!model) return false;
  if (model.kind === "house" || model.visitor_id === visitorId) return true;
  return !!getDb().prepare("SELECT 1 FROM runs WHERE model_id = ? AND pinned = 1").get(modelId);
}

function read(rel: string, ext: string): ServedFile {
  try {
    return { bytes: fs.readFileSync(dataPath(rel)), contentType: CONTENT_TYPES[ext] };
  } catch {
    throw notFound();
  }
}

/** `segments` are the decoded path parts after /api/files/; `rawPath` is the request path as sent. */
export function servedFile(segments: string[], rawPath: string, visitor: Visitor): ServedFile {
  if (/%2f|%5c|%2e|\.\./i.test(rawPath)) throw notFound();
  if (segments.some((s) => s === "" || s.includes("/") || s.includes("\\") || s.includes(".."))) throw notFound();

  if (segments.length === 2 && segments[0] === "models") {
    const m = MODEL_FILE_RE.exec(segments[1]);
    if (!m || !modelVisible(m[1], visitor.id)) throw notFound();
    const model = getModel(m[1])!;
    return read(model.file, "jpg");
  }

  if (segments.length === 3 && segments[0] === "results" && RUN_ID_RE.test(segments[1])) {
    const m = RESULT_FILE_RE.exec(segments[2]);
    if (!m) throw notFound();
    const run = getRunRow(segments[1]);
    const model = run ? getModel(run.model_id) : undefined;
    if (!run || !model || !canView(run, model, visitor)) throw notFound();
    const rel = `results/${run.id}/${segments[2]}`;
    const known = getDb()
      .prepare("SELECT 1 FROM attempts WHERE run_id = ? AND product_id = ? AND attempt = ? AND result_file = ?")
      .get(run.id, m[1], Number(m[2]), rel);
    if (!known) throw notFound();
    return read(rel, m[3]);
  }

  throw notFound();
}
