import "server-only";
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { config } from "./config";

// SQLite at DATA_DIR/app.db (ARCH.md ## Data model). WAL mode, tables created on first open.
// run_products.verdict and run_products.reason are not in ARCH.md: they hold the verdict of a
// product that never got a try-on (no usable photo), since that product has no attempt row.

export type DB = Database.Database;

export interface ModelRow {
  id: string;
  kind: "house" | "visitor";
  file: string;
  visitor_id: string | null;
  consent_at: string;
  created_at: string;
  expires_at: string | null;
  clothsy_image_id: string | null;
  clothsy_image_expires_at: string | null;
}

export interface RunRow {
  id: string;
  model_id: string;
  visitor_id: string;
  owner: number;
  pinned: number;
  created_at: string;
  finished_at: string | null;
}

export interface RunProductRow {
  run_id: string;
  product_id: string;
  position: number;
  stage: string;
  pick_json: string | null;
  enabled: number;
  failed_step: string | null;
  failure_message: string | null;
  verdict: string | null;
  reason: string | null;
}

export interface AttemptRow {
  run_id: string;
  product_id: string;
  attempt: number;
  image_id: string;
  idempotency_key: string;
  clothsy_tryon_id: string | null;
  status: "pending" | "success" | "failed";
  started_at: string | null;
  finished_at: string | null;
  elapsed_ms: number | null;
  result_file: string | null;
  verdict: string | null;
  reason: string | null;
  attributes_json: string | null;
  failure_message: string | null;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS models (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  file TEXT NOT NULL,
  visitor_id TEXT,
  consent_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT,
  clothsy_image_id TEXT,
  clothsy_image_expires_at TEXT
);
CREATE TABLE IF NOT EXISTS garment_uploads (
  image_id TEXT PRIMARY KEY,
  clothsy_image_id TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  model_id TEXT NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  visitor_id TEXT NOT NULL,
  owner INTEGER NOT NULL DEFAULT 0,
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE TABLE IF NOT EXISTS run_products (
  run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  stage TEXT NOT NULL,
  pick_json TEXT,
  enabled INTEGER NOT NULL DEFAULT 0,
  failed_step TEXT,
  failure_message TEXT,
  verdict TEXT,
  reason TEXT,
  PRIMARY KEY (run_id, product_id)
);
CREATE TABLE IF NOT EXISTS attempts (
  run_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  attempt INTEGER NOT NULL,
  image_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  clothsy_tryon_id TEXT,
  status TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT,
  elapsed_ms INTEGER,
  result_file TEXT,
  verdict TEXT,
  reason TEXT,
  attributes_json TEXT,
  failure_message TEXT,
  PRIMARY KEY (run_id, product_id, attempt),
  FOREIGN KEY (run_id, product_id) REFERENCES run_products(run_id, product_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS attempts_started_at ON attempts(started_at);
CREATE INDEX IF NOT EXISTS runs_visitor ON runs(visitor_id);
`;

interface DbHolder {
  db: DB;
  file: string;
}

const g = globalThis as unknown as { __preflightDb?: DbHolder };

export function getDb(): DB {
  const file = path.join(config.dataDir(), "app.db");
  if (g.__preflightDb && g.__preflightDb.file === file && g.__preflightDb.db.open) return g.__preflightDb.db;
  if (g.__preflightDb?.db.open) g.__preflightDb.db.close();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  db.exec(SCHEMA);
  g.__preflightDb = { db, file };
  return db;
}

export function closeDb(): void {
  if (g.__preflightDb?.db.open) g.__preflightDb.db.close();
  g.__preflightDb = undefined;
}

export function nowIso(): string {
  return new Date().toISOString();
}
