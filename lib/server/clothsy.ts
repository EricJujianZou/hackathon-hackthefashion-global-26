import "server-only";
import { Clothsy } from "clothsy-ai";
import type { FetchLike, TryOn, UploadedImage, CreatedTryOn } from "clothsy-ai";
import { config, LIMITS } from "./config";

// The only module that talks to the Clothsy try-on API (ARCH.md ## External services).
// Tests pass a fake `fetch` with configureClothsy, so no test spends a credit.

interface ClothsyTestOptions {
  fetch?: FetchLike;
  retryDelayMs?: number;
}

const g = globalThis as unknown as {
  __preflightClothsy?: { key: string; baseUrl: string; client: Clothsy; accountClient: Clothsy };
  __preflightClothsyOpts?: ClothsyTestOptions;
  __preflightCredits?: { value: number; at: number };
};

export class NoClothsyKeyError extends Error {
  constructor() {
    super("CLOTHSY_API_KEY is not set");
  }
}

export function configureClothsy(opts: ClothsyTestOptions | undefined): void {
  g.__preflightClothsyOpts = opts;
  g.__preflightClothsy = undefined;
  g.__preflightCredits = undefined;
}

export function hasClothsyKey(): boolean {
  return config.clothsyKey() !== "";
}

function clients(): { client: Clothsy; accountClient: Clothsy } {
  const key = config.clothsyKey();
  if (!key) throw new NoClothsyKeyError();
  // CLOTHSY_BASE_URL is unset in production, so the SDK uses its default
  // https://api.clothsyai.fabricvton.com/api/v1. e2e/run-local.sh sets it to e2e/fake-clothsy.mjs.
  const baseUrl = config.clothsyBaseUrl();
  const cached = g.__preflightClothsy;
  if (cached && cached.key === key && cached.baseUrl === baseUrl) return cached;
  const opts = g.__preflightClothsyOpts ?? {};
  const base = {
    apiKey: key,
    baseUrl: baseUrl || undefined,
    fetch: opts.fetch,
    retryDelayMs: opts.retryDelayMs,
  } as ConstructorParameters<typeof Clothsy>[0];
  const client = new Clothsy({ ...base, timeoutMs: 60_000, maxRetries: 2 });
  // GET /account runs inside page requests, so it gets a short timeout and one retry.
  const accountClient = new Clothsy({ ...base, timeoutMs: 10_000, maxRetries: 1 });
  g.__preflightClothsy = { key, baseUrl, client, accountClient };
  return g.__preflightClothsy;
}

/** Remaining credits. Cached for 60 s unless fresh is true. Throws when the key is missing or the call fails. */
export async function getCredits(opts: { fresh?: boolean } = {}): Promise<number> {
  const cached = g.__preflightCredits;
  if (!opts.fresh && cached && Date.now() - cached.at < LIMITS.creditCacheMs) return cached.value;
  const value = await clients().accountClient.account.credits();
  if (!Number.isFinite(value)) throw new Error("Clothsy returned no credit count");
  g.__preflightCredits = { value, at: Date.now() };
  return value;
}

export function setCachedCredits(value: number): void {
  g.__preflightCredits = { value, at: Date.now() };
}

export async function uploadImage(bytes: Uint8Array, filename: string): Promise<UploadedImage> {
  return clients().client.images.upload(bytes, { filename, contentType: "image/jpeg" });
}

export async function createTryOn(params: {
  personImageId: string;
  garmentImageId: string;
  title: string;
  idempotencyKey: string;
}): Promise<CreatedTryOn> {
  return clients().client.tryons.create({
    person: { imageId: params.personImageId },
    garment: { imageId: params.garmentImageId },
    title: params.title.slice(0, 120),
    consent: true,
    idempotencyKey: params.idempotencyKey,
  });
}

export async function retrieveTryOn(id: string): Promise<TryOn> {
  return clients().client.tryons.retrieve(id);
}

/** Downloads a result file byte for byte: 30 s timeout, 2 retries. */
export async function downloadResult(url: string): Promise<{ bytes: Buffer; contentType: string }> {
  const fetchImpl: FetchLike = g.__preflightClothsyOpts?.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const delay = g.__preflightClothsyOpts?.retryDelayMs ?? 1000;
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, delay * 2 ** (attempt - 1)));
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`result download returned ${res.status}`);
      const bytes = Buffer.from(await res.arrayBuffer());
      if (bytes.length === 0) throw new Error("result download was empty");
      return { bytes, contentType: (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase() };
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("result download failed");
}
