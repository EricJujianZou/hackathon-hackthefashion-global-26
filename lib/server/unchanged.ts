import "server-only";
import sharp from "sharp";
import { LIMITS } from "./config";

// The unchanged test (ARCH.md, POST /api/runs, step 3): both images resized to 64 x 64
// greyscale; a mean absolute difference under UNCHANGED_THRESHOLD (6 of 255) means the
// try-on returned the person photo unchanged.

export const UNCHANGED_THRESHOLD = LIMITS.unchangedThreshold;

async function thumb(input: Buffer): Promise<Buffer> {
  return sharp(input)
    .rotate()
    .flatten({ background: "#ffffff" })
    .resize(64, 64, { fit: "fill" })
    .toColourspace("b-w")
    .raw()
    .toBuffer();
}

export async function meanDifference(a: Buffer, b: Buffer): Promise<number> {
  const [ta, tb] = await Promise.all([thumb(a), thumb(b)]);
  let sum = 0;
  for (let i = 0; i < ta.length; i++) sum += Math.abs(ta[i] - tb[i]);
  return sum / ta.length;
}

export async function isUnchanged(result: Buffer, person: Buffer): Promise<boolean> {
  return (await meanDifference(result, person)) < UNCHANGED_THRESHOLD;
}
