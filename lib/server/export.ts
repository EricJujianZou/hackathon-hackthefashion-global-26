import "server-only";
import { findImage, findProduct } from "./catalog";
import { config } from "./config";
import type { AttemptRow, RunProductRow } from "./db";
import { attemptRows, productRows, productVerdict, storedPick } from "./runs";

// The switch-on list (GET /api/runs/{id}/export.csv): one row per product in request order,
// RFC 4180 CSV with CRLF line ends. Rows of unfinished products have an empty verdict and
// switch_on "no". Photo URLs are absolute, built from PUBLIC_BASE_URL.

export const CSV_HEADER = [
  "product_id",
  "product_name",
  "switch_on",
  "verdict",
  "reason",
  "tryon_photo_url",
  "photo_kind",
  "category",
  "tryon_title",
  "tryon_seconds",
  "attempts",
];

/** Quotes a field that holds a comma, a quote or a line break; a leading = + @ is prefixed with ' so a spreadsheet does not run it. */
export function csvField(value: string | number | null | undefined): string {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function row(fields: (string | number | null | undefined)[]): string {
  return fields.map(csvField).join(",");
}

function productLine(p: RunProductRow, attempts: AttemptRow[]): string {
  const product = findProduct(p.product_id);
  const pick = storedPick(p);
  const finished = p.stage === "done";
  const { verdict, reason } = finished ? productVerdict(p, attempts) : { verdict: null, reason: null };
  // The attempt that gave the verdict, else the last one; its photo is the one to use.
  const checked = [...attempts].reverse().find((a) => a.verdict) ?? attempts[attempts.length - 1];
  const imageId = checked?.image_id ?? pick?.imageId ?? null;
  const imageUrl = imageId ? findImage(imageId)?.image.url : undefined;
  const seconds = checked?.elapsed_ms != null ? (checked.elapsed_ms / 1000).toFixed(1) : "";
  return row([
    p.product_id,
    product?.name ?? p.product_id,
    finished && p.enabled === 1 ? "yes" : "no",
    verdict ?? "",
    reason ?? "",
    imageUrl ? `${config.publicBaseUrl()}${imageUrl}` : "",
    imageId && pick?.kinds ? (pick.kinds[imageId] ?? "") : "",
    pick?.category ?? "",
    pick?.tryonTitle ?? "",
    seconds,
    attempts.length,
  ]);
}

export function exportCsv(runId: string): string {
  const all = attemptRows(runId);
  const lines = [row(CSV_HEADER)];
  for (const p of productRows(runId)) lines.push(productLine(p, all.filter((a) => a.product_id === p.product_id)));
  return lines.join("\r\n") + "\r\n";
}
