import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/openai", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/server/openai")>();
  return { ...real, checkPersonPhoto: vi.fn(), pickPhotos: vi.fn(), checkResult: vi.fn() };
});

import { POST } from "@/app/api/models/route";
import { getDb } from "@/lib/server/db";
import { OpenAIFailedError, checkPersonPhoto } from "@/lib/server/openai";
import { type TestEnv, VISITOR_A, jpeg, request, setupEnv } from "./helpers";

const PASS = { onePerson: true, looksAdult: true, facingCamera: true, headToHipsVisible: true };
let env: TestEnv;

beforeEach(() => {
  env = setupEnv();
  vi.mocked(checkPersonPhoto).mockReset().mockResolvedValue(PASS);
});

function upload(fields: { consent?: string; file?: Blob | string; filename?: string }, headers: Record<string, string> = {}) {
  const form = new FormData();
  if (fields.consent !== undefined) form.set("consent", fields.consent);
  if (fields.file !== undefined) {
    if (typeof fields.file === "string") form.set("file", fields.file);
    else form.set("file", fields.file, fields.filename ?? "photo.jpg");
  }
  return POST(request("POST", "/api/models", { visitor: VISITOR_A, body: form, headers }));
}

function modelFiles(): string[] {
  const dir = path.join(env.dataDir, "models");
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
}

async function errorOf(res: Response) {
  return ((await res.json()) as { error: { code: string; message: string } }).error;
}

describe("POST /api/models", () => {
  it("stores a consented photo as JPEG and returns 201 with the model", async () => {
    const res = await upload({ consent: "true", file: new Blob([new Uint8Array(await jpeg(800, 1200))], { type: "image/jpeg" }) });
    expect(res.status).toBe(201);
    const { model } = (await res.json()) as { model: { id: string; kind: string; url: string; expiresAt: string } };
    expect(model.id).toMatch(/^mdl_[0-9A-Za-z]{12}$/);
    expect(model.kind).toBe("visitor");
    expect(model.url).toBe(`/api/files/models/${model.id}.jpg`);
    const ttl = Date.parse(model.expiresAt) - Date.now();
    expect(ttl).toBeGreaterThan(23.9 * 3600_000);
    expect(ttl).toBeLessThanOrEqual(24 * 3600_000);
    const row = getDb().prepare("SELECT * FROM models WHERE id = ?").get(model.id) as { visitor_id: string; consent_at: string };
    expect(row.visitor_id).toBe(VISITOR_A);
    expect(row.consent_at).toBeTruthy();
    expect(modelFiles()).toEqual([`${model.id}.jpg`]);
  });

  it("converts a WebP to JPEG at most 1600 px on the long side", async () => {
    const webp = await sharp({ create: { width: 2400, height: 3000, channels: 3, background: { r: 10, g: 90, b: 60 } } })
      .webp()
      .toBuffer();
    const res = await upload({ consent: "true", file: new Blob([new Uint8Array(webp)], { type: "image/webp" }), filename: "p.webp" });
    expect(res.status).toBe(201);
    const [name] = modelFiles();
    const meta = await sharp(fs.readFileSync(path.join(env.dataDir, "models", name))).metadata();
    expect(meta.format).toBe("jpeg");
    expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBe(1600);
  });

  it("refuses a missing consent with 400 consent_required", async () => {
    const res = await upload({ file: new Blob([new Uint8Array(await jpeg(100, 100))]) });
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toEqual({ code: "consent_required", message: "Tick the consent box first." });
  });

  it("refuses a missing file with 400 bad_request", async () => {
    const res = await upload({ consent: "true" });
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toEqual({ code: "bad_request", message: "Add a photo." });
  });

  it("refuses an 11 MB file with 413", async () => {
    const big = new Blob([new Uint8Array(11 * 1024 * 1024)], { type: "image/jpeg" });
    const res = await upload({ consent: "true", file: big });
    expect(res.status).toBe(413);
    expect((await errorOf(res)).code).toBe("file_too_large");
    expect(checkPersonPhoto).not.toHaveBeenCalled();
  });

  it("refuses a text file with 415", async () => {
    const res = await upload({ consent: "true", file: new Blob(["not an image"], { type: "text/plain" }), filename: "a.txt" });
    expect(res.status).toBe(415);
    expect(await errorOf(res)).toEqual({ code: "unsupported_image", message: "Use a JPEG, PNG or WebP photo." });
  });

  it("rejects a photo the check fails with 422 and keeps no file or row", async () => {
    for (const field of ["onePerson", "looksAdult", "facingCamera", "headToHipsVisible"] as const) {
      vi.mocked(checkPersonPhoto).mockResolvedValueOnce({ ...PASS, [field]: false });
      const res = await upload({ consent: "true", file: new Blob([new Uint8Array(await jpeg(600, 900))]) });
      expect(res.status).toBe(422);
      expect((await errorOf(res)).code).toBe("photo_rejected");
    }
    expect(modelFiles()).toEqual([]);
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM models").get()).toEqual({ n: 0 });
  });

  it("returns 500 server_error when OpenAI fails twice", async () => {
    vi.mocked(checkPersonPhoto).mockRejectedValueOnce(new OpenAIFailedError("down"));
    const res = await upload({ consent: "true", file: new Blob([new Uint8Array(await jpeg(600, 900))]) });
    expect(res.status).toBe(500);
    expect((await errorOf(res)).code).toBe("server_error");
    expect(modelFiles()).toEqual([]);
  });

  it("never calls Clothsy", async () => {
    await upload({ consent: "true", file: new Blob([new Uint8Array(await jpeg(600, 900))]) });
    expect(env.clothsy.calls).toEqual([]);
  });
});
