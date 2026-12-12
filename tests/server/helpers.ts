// Shared set-up for the route handler tests: a temporary DATA_DIR and SEED_DIR per test file,
// a fake Clothsy API behind configureClothsy (no test ever reaches the real API or spends a
// credit), request builders with visitor and owner cookies, and direct row inserts.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { configureClothsy } from "@/lib/server/clothsy";
import { closeDb, getDb } from "@/lib/server/db";
import { resetQueue } from "@/lib/server/queue";
import { ownerCookieValue } from "@/lib/server/visitor";

export const VISITOR_A = "a".repeat(32);
export const VISITOR_B = "b".repeat(32);
export const OWNER_TOKEN = "test-owner-token";
export const BASE = "http://localhost:3000";

/* ---------- fake Clothsy API ---------- */

export interface FakeTryOn {
  id: string;
  key: string;
  body: Record<string, unknown>;
  status: "pending" | "success" | "failed";
  resultUrl: string | null;
  message?: string;
}

export interface FakeClothsy {
  fetch: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  credits: number;
  uploads: { filename: string; size: number }[];
  creates: { key: string; body: Record<string, unknown> }[];
  tryons: Map<string, FakeTryOn>;
  /** Return a Response to override the next POST /tryons answer; return undefined for the default. */
  onCreate?: (n: number) => Response | undefined;
  onUpload?: (n: number) => Response | undefined;
  /** What GET /tryons/{id} reports; default: success on the first poll. */
  onRetrieve?: (t: FakeTryOn) => Partial<FakeTryOn> | undefined;
  resultBytes: Buffer;
  resultType: string;
  calls: string[];
}

export function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

export function fakeClothsy(): FakeClothsy {
  let uploadN = 0;
  let createN = 0;
  const fake: FakeClothsy = {
    credits: 100,
    uploads: [],
    creates: [],
    tryons: new Map(),
    resultBytes: Buffer.alloc(0),
    resultType: "image/png",
    calls: [],
    fetch: async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      const method = (init?.method ?? "GET").toUpperCase();
      fake.calls.push(`${method} ${url.pathname}`);
      if (url.hostname === "results.test") {
        return new Response(new Uint8Array(fake.resultBytes), { status: 200, headers: { "content-type": fake.resultType } });
      }
      const p = url.pathname.replace(/^\/api\/v1/, "");
      if (method === "GET" && p === "/account") return jsonResponse({ credits: fake.credits });
      if (method === "POST" && p === "/images") {
        const n = ++uploadN;
        const override = fake.onUpload?.(n);
        if (override) return override;
        const file = (init?.body as FormData).get("file") as File;
        fake.uploads.push({ filename: file.name, size: file.size });
        return jsonResponse({ id: `img_${n}`, expiresAt: new Date(Date.now() + 24 * 3600_000).toISOString() }, 201);
      }
      if (method === "POST" && p === "/tryons") {
        const n = ++createN;
        const key = new Headers(init?.headers).get("idempotency-key") ?? "";
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        fake.creates.push({ key, body });
        const override = fake.onCreate?.(n);
        if (override) return override;
        const existing = [...fake.tryons.values()].find((t) => t.key === key);
        if (existing) return jsonResponse({ id: existing.id, status: existing.status }, 200);
        const t: FakeTryOn = { id: `tr_${fake.tryons.size + 1}`, key, body, status: "pending", resultUrl: null };
        fake.tryons.set(t.id, t);
        return jsonResponse({ id: t.id, status: "pending", pollUrl: `/api/v1/tryons/${t.id}` }, 202);
      }
      const m = /^\/tryons\/([^/]+)$/.exec(p);
      if (method === "GET" && m) {
        const t = fake.tryons.get(decodeURIComponent(m[1]));
        if (!t) return jsonResponse({ error: "Not found", code: "NOT_FOUND" }, 404);
        const change = fake.onRetrieve ? fake.onRetrieve(t) : { status: "success" as const, resultUrl: `https://results.test/${t.id}.png` };
        Object.assign(t, change ?? {});
        return jsonResponse({ id: t.id, status: t.status, resultUrl: t.resultUrl, message: t.message });
      }
      return jsonResponse({ error: "Not found", code: "NOT_FOUND" }, 404);
    },
  };
  return fake;
}

/* ---------- environment ---------- */

export interface TestEnv {
  dataDir: string;
  seedDir: string;
  clothsy: FakeClothsy;
}

/** A fresh database, data folder, seed folder, fake Clothsy and stopped queue. */
export function setupEnv(opts: { key?: boolean } = {}): TestEnv {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "preflight-test-"));
  const dataDir = path.join(root, "data");
  const seedDir = path.join(root, "seed");
  fs.mkdirSync(seedDir, { recursive: true });
  closeDb();
  process.env.DATA_DIR = dataDir;
  process.env.SEED_DIR = seedDir;
  process.env.OWNER_TOKEN = OWNER_TOKEN;
  process.env.PUBLIC_BASE_URL = "https://preflight.test";
  delete process.env.LIVE_TRYONS_PER_VISITOR;
  delete process.env.LIVE_TRYONS_PER_DAY;
  delete process.env.CREDIT_FLOOR;
  delete process.env.CLOTHSY_BASE_URL;
  if (opts.key === false) delete process.env.CLOTHSY_API_KEY;
  else process.env.CLOTHSY_API_KEY = "test-clothsy-key";
  const clothsy = fakeClothsy();
  configureClothsy({ fetch: clothsy.fetch, retryDelayMs: 1 });
  resetQueue({ backoffMs: 1 });
  getDb();
  return { dataDir, seedDir, clothsy };
}

/* ---------- requests ---------- */

export function cookieHeader(opts: { visitor?: string; owner?: boolean }): string {
  const parts: string[] = [];
  if (opts.visitor) parts.push(`pf_visitor=${opts.visitor}`);
  if (opts.owner) parts.push(`pf_owner=${ownerCookieValue()}`);
  return parts.join("; ");
}

export function request(
  method: string,
  pathAndQuery: string,
  opts: { visitor?: string; owner?: boolean; json?: unknown; body?: BodyInit; headers?: Record<string, string> } = {},
): Request {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  const cookie = cookieHeader(opts);
  if (cookie) headers.cookie = cookie;
  let body = opts.body;
  if (opts.json !== undefined) {
    body = JSON.stringify(opts.json);
    headers["content-type"] = "application/json";
  }
  return new Request(BASE + pathAndQuery, { method, headers, body });
}

export function params<T>(value: T): { params: Promise<T> } {
  return { params: Promise.resolve(value) };
}

/* ---------- images ---------- */

export async function jpeg(width: number, height: number, colour = { r: 200, g: 120, b: 80 }): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: colour } }).jpeg().toBuffer();
}

export async function png(width: number, height: number, colour = { r: 20, g: 40, b: 200 }): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: colour } }).png().toBuffer();
}

/* ---------- rows ---------- */

const iso = (msAgo = 0) => new Date(Date.now() - msAgo).toISOString();

export function insertModel(id: string, visitorId: string | null, opts: { expiresInMs?: number; file?: Buffer } = {}): void {
  const kind = id === "house" ? "house" : "visitor";
  const file = `models/${id}.jpg`;
  const expires = kind === "house" ? null : new Date(Date.now() + (opts.expiresInMs ?? 3600_000)).toISOString();
  getDb()
    .prepare("INSERT INTO models (id, kind, file, visitor_id, consent_at, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(id, kind, file, visitorId, iso(), iso(), expires);
  if (opts.file) {
    const full = path.join(process.env.DATA_DIR as string, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, opts.file);
  }
}

export function insertRun(
  id: string,
  modelId: string,
  visitorId: string,
  opts: { owner?: boolean; pinned?: boolean; finished?: boolean; createdMsAgo?: number } = {},
): void {
  getDb()
    .prepare("INSERT INTO runs (id, model_id, visitor_id, owner, pinned, created_at, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(id, modelId, visitorId, opts.owner ? 1 : 0, opts.pinned ? 1 : 0, iso(opts.createdMsAgo ?? 0), opts.finished ? iso() : null);
}

export interface ProductOpts {
  position?: number;
  stage?: string;
  pick?: Record<string, unknown> | null;
  enabled?: boolean;
  failedStep?: string | null;
  failureMessage?: string | null;
  verdict?: string | null;
  reason?: string | null;
}

/** A stored pick for a catalogue product, ranking its photos in catalogue order. */
export function pickFor(productId: string, imageIds: string[], kinds?: Record<string, string>): Record<string, unknown> {
  const k = kinds ?? Object.fromEntries(imageIds.map((id) => [id, "on_model"]));
  return {
    imageId: imageIds[0],
    mainKind: k[imageIds[0]],
    pickedKind: k[imageIds[0]],
    replacedMain: false,
    category: "top",
    tryonTitle: `${productId} title`,
    rankedImageIds: imageIds,
    kinds: k,
  };
}

export function insertProduct(runId: string, productId: string, opts: ProductOpts = {}): void {
  getDb()
    .prepare(
      `INSERT INTO run_products (run_id, product_id, position, stage, pick_json, enabled, failed_step, failure_message, verdict, reason)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      runId,
      productId,
      opts.position ?? 0,
      opts.stage ?? "done",
      opts.pick === undefined || opts.pick === null ? null : JSON.stringify(opts.pick),
      opts.enabled ? 1 : 0,
      opts.failedStep ?? null,
      opts.failureMessage ?? null,
      opts.verdict ?? null,
      opts.reason ?? null,
    );
}

export interface AttemptOpts {
  status?: "pending" | "success" | "failed";
  startedMsAgo?: number | null;
  elapsedMs?: number | null;
  resultFile?: string | null;
  resultBytes?: Buffer;
  verdict?: string | null;
  reason?: string | null;
  attributes?: unknown[] | null;
  failureMessage?: string | null;
  tryonId?: string | null;
}

export function insertAttempt(runId: string, productId: string, attempt: number, imageId: string, opts: AttemptOpts = {}): void {
  const started = opts.startedMsAgo === null ? null : iso(opts.startedMsAgo ?? 60_000);
  getDb()
    .prepare(
      `INSERT INTO attempts (run_id, product_id, attempt, image_id, idempotency_key, clothsy_tryon_id, status, started_at,
         finished_at, elapsed_ms, result_file, verdict, reason, attributes_json, failure_message)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      runId,
      productId,
      attempt,
      imageId,
      `${runId}-${productId}-${attempt}`,
      opts.tryonId ?? null,
      opts.status ?? "success",
      started,
      opts.status === "pending" ? null : iso(),
      opts.elapsedMs === undefined ? 41_200 : opts.elapsedMs,
      opts.resultFile ?? null,
      opts.verdict ?? null,
      opts.reason ?? null,
      opts.attributes ? JSON.stringify(opts.attributes) : null,
      opts.failureMessage ?? null,
    );
  if (opts.resultFile && opts.resultBytes) {
    const full = path.join(process.env.DATA_DIR as string, opts.resultFile);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, opts.resultBytes);
  }
}

export const ALL_MATCH = ["colour", "pattern", "neckline", "sleeves", "length", "details"].map((name) => ({
  name,
  status: "match",
  note: "",
}));
