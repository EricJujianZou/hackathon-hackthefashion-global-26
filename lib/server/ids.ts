import "server-only";
import crypto from "node:crypto";

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

// "mdl_" or "run_" plus 12 base62 characters (ARCH.md ## Data model).
export function newId(prefix: "mdl_" | "run_"): string {
  let out = "";
  while (out.length < 12) {
    for (const b of crypto.randomBytes(16)) {
      // 248 = 4 * 62, so the modulo below has no bias
      if (b < 248 && out.length < 12) out += BASE62[b % 62];
    }
  }
  return prefix + out;
}

export const MODEL_ID_RE = /^(house|mdl_[0-9A-Za-z]{12})$/;
export const RUN_ID_RE = /^run_[0-9A-Za-z]{12}$/;
export const PRODUCT_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
