import "server-only";
import path from "node:path";

// Env vars from ARCH.md ## Env vars, read on every call so tests can change them.

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.floor(n) : fallback;
}

export const config = {
  dataDir: () => path.resolve(process.env.DATA_DIR?.trim() || "./data"),
  seedDir: () => path.resolve(process.env.SEED_DIR?.trim() || "./seed"),
  publicDir: () => path.resolve(process.env.PUBLIC_DIR?.trim() || "./public"),
  clothsyKey: () => process.env.CLOTHSY_API_KEY?.trim() || "",
  // Unset in production, so the SDK uses its default https://api.clothsyai.fabricvton.com/api/v1.
  // The local demo story run (e2e/run-local.sh) points it at e2e/fake-clothsy.mjs.
  clothsyBaseUrl: () => process.env.CLOTHSY_BASE_URL?.trim() || "",
  openaiModel: () => process.env.OPENAI_MODEL?.trim() || "gpt-5.5",
  ownerToken: () => process.env.OWNER_TOKEN?.trim() || "",
  perVisitor: () => intEnv("LIVE_TRYONS_PER_VISITOR", 4),
  perDay: () => intEnv("LIVE_TRYONS_PER_DAY", 40),
  creditFloor: () => intEnv("CREDIT_FLOOR", 5),
  publicBaseUrl: () =>
    (process.env.PUBLIC_BASE_URL?.trim() || "https://hackthefashion-global-26.ericzou.dev").replace(/\/+$/, ""),
};

export const LIMITS = {
  maxUploadBytes: 10 * 1024 * 1024,
  modelLongSide: 1600,
  openaiLongSide: 1024,
  pickConcurrency: 4,
  checkConcurrency: 4,
  tryonConcurrency: 3,
  startsPerMinute: 12,
  pollsPerMinute: 50,
  uploadsPerMinute: 25,
  pollIntervalMs: 3_000,
  tryonTimeoutMs: 10 * 60_000,
  clothsyIdMarginMs: 10 * 60_000,
  creditCacheMs: 60_000,
  visitorPhotoTtlMs: 24 * 3_600_000,
  houseRunTtlMs: 7 * 24 * 3_600_000,
  unchangedThreshold: 6,
  maxProducts: 12,
};
