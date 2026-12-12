import "server-only";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { config, LIMITS } from "./config";

// Files under DATA_DIR: models/<modelId>.jpg and results/<runId>/<productId>-<attempt>.<ext>.

export function dataPath(rel: string): string {
  return path.join(config.dataDir(), rel);
}

export function modelRel(modelId: string): string {
  return `models/${modelId}.jpg`;
}

export function resultRel(runId: string, productId: string, attempt: number, ext: string): string {
  return `results/${runId}/${productId}-${attempt}.${ext}`;
}

export function writeData(rel: string, bytes: Buffer): void {
  const full = dataPath(rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, bytes);
}

export function removeData(rel: string): void {
  fs.rmSync(dataPath(rel), { force: true, recursive: true });
}

export function readData(rel: string): Buffer {
  return fs.readFileSync(dataPath(rel));
}

export function extFromContentType(contentType: string, bytes: Buffer): "jpg" | "png" | "webp" {
  if (contentType === "image/png") return "png";
  if (contentType === "image/webp") return "webp";
  if (contentType === "image/jpeg" || contentType === "image/jpg") return "jpg";
  // no usable Content-Type: look at the first bytes
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return "png";
  if (bytes.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  return "jpg";
}

export const CONTENT_TYPES: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

export class UnreadableImageError extends Error {}

/**
 * Converts an uploaded photo to JPEG at most 1600 px on the long side. sharp drops all
 * metadata (EXIF, GPS) unless asked to keep it; rotate() applies the EXIF orientation first.
 */
export async function normaliseUpload(input: Buffer): Promise<Buffer> {
  let format: string | undefined;
  try {
    format = (await sharp(input).metadata()).format;
  } catch {
    throw new UnreadableImageError("not an image");
  }
  if (format !== "jpeg" && format !== "png" && format !== "webp") throw new UnreadableImageError(`format ${format}`);
  try {
    return await sharp(input)
      .rotate()
      .resize(LIMITS.modelLongSide, LIMITS.modelLongSide, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 88, mozjpeg: true })
      .toBuffer();
  } catch {
    throw new UnreadableImageError("decode failed");
  }
}

/** The 1024 px JPEG copy sent to OpenAI. */
export async function forOpenAI(input: Buffer): Promise<Buffer> {
  return sharp(input)
    .rotate()
    .resize(LIMITS.openaiLongSide, LIMITS.openaiLongSide, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 85 })
    .toBuffer();
}

/** A JPEG Clothsy accepts: at most 1600 px and under 4 MB. Catalogue and model photos already are. */
export async function forClothsy(input: Buffer): Promise<Buffer> {
  const meta = await sharp(input).metadata();
  const small = (meta.width ?? 0) <= LIMITS.modelLongSide && (meta.height ?? 0) <= LIMITS.modelLongSide;
  if (meta.format === "jpeg" && small && input.length < 4 * 1024 * 1024) return input;
  return sharp(input)
    .rotate()
    .resize(LIMITS.modelLongSide, LIMITS.modelLongSide, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 85 })
    .toBuffer();
}
