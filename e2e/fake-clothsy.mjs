// A local stand-in for the Clothsy try-on API, used only by the local demo story run
// (e2e/run-local.sh) when no CLOTHSY_API_KEY is on the box. It answers the four calls
// the product makes, in the shapes the clothsy-ai 0.1.1 SDK reads:
//   GET  /api/v1/account        {credits}
//   POST /api/v1/images         multipart `file` -> 201 {id, expiresAt}
//   POST /api/v1/tryons         {personImageId, garmentImageId, title, consent} + Idempotency-Key -> 202 {id, status, pollUrl}
//   GET  /api/v1/tryons/{id}    {id, status, resultUrl, message}
//   GET  /results/{id}          the result file
// It does not make try-on images. A successful result is the garment photo the product
// uploaded; an "unchanged" result is the person photo, which the product's unchanged test
// catches. Which attempts fail or come back unchanged is set by env vars, keyed by the
// end of the Idempotency-Key ("<runId>-<productId>-<attempt>"):
//   FAKE_CLOTHSY_PORT        port to listen on (required)
//   FAKE_CLOTHSY_FAIL        comma list of "<productId>-<attempt>" that end with status failed
//   FAKE_CLOTHSY_UNCHANGED   comma list of "<productId>-<attempt>" that return the person photo
//   FAKE_CLOTHSY_TRYON_MS    how long a try-on stays pending (default 8000)
// Every request is logged to stdout as one line.
import http from "node:http";
import { randomBytes } from "node:crypto";

const port = Number(process.env.FAKE_CLOTHSY_PORT);
if (!Number.isInteger(port) || port <= 0) {
  console.error("fake-clothsy: set FAKE_CLOTHSY_PORT");
  process.exit(1);
}
const list = (name) =>
  new Set((process.env[name] ?? "").split(",").map((s) => s.trim()).filter(Boolean));
const failSet = list("FAKE_CLOTHSY_FAIL");
const unchangedSet = list("FAKE_CLOTHSY_UNCHANGED");
const tryonMs = Number(process.env.FAKE_CLOTHSY_TRYON_MS ?? 8000);

const images = new Map(); // id -> {bytes, type}
const tryons = new Map(); // id -> {id, key, person, garment, createdAt, outcome}
const byKey = new Map(); // idempotency key -> try-on id

const FAILED_MESSAGE = "That try-on did not finish. Your credit has been returned.";

function json(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function error(res, status, code, message) {
  json(res, status, { error: message, code });
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

function newId(prefix) {
  return `${prefix}_${randomBytes(6).toString("hex")}`;
}

function outcomeFor(key) {
  // "<runId>-<productId>-<attempt>": runId has no "-", productId may.
  const rest = key.slice(key.indexOf("-") + 1);
  if (failSet.has(rest)) return "failed";
  if (unchangedSet.has(rest)) return "unchanged";
  return "success";
}

function view(t, base) {
  if (Date.now() - t.createdAt < tryonMs) return { id: t.id, status: "pending", resultUrl: null, message: null };
  if (t.outcome === "failed") return { id: t.id, status: "failed", resultUrl: null, message: FAILED_MESSAGE };
  return { id: t.id, status: "success", resultUrl: `${base}/results/${t.id}`, message: null };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${port}`);
  const base = `http://127.0.0.1:${port}`;
  const p = url.pathname;
  console.log(`${new Date().toISOString()} ${req.method} ${p}`);
  try {
    if (p.startsWith("/api/v1/") && req.headers.authorization?.startsWith("Bearer ") !== true) {
      return error(res, 401, "UNAUTHORIZED", "Missing API key.");
    }
    if (req.method === "GET" && p === "/api/v1/account") {
      return json(res, 200, { credits: 100, scope: "tryon" });
    }
    if (req.method === "POST" && p === "/api/v1/images") {
      const body = await readBody(req);
      const form = await new Response(body, { headers: { "content-type": req.headers["content-type"] ?? "" } }).formData();
      const file = form.get("file");
      if (!file || typeof file === "string") return error(res, 400, "VALIDATION_ERROR", "Add a file.");
      const id = newId("img");
      images.set(id, { bytes: Buffer.from(await file.arrayBuffer()), type: file.type || "image/jpeg" });
      return json(res, 201, { id, expiresAt: new Date(Date.now() + 24 * 3600_000).toISOString() });
    }
    if (req.method === "POST" && p === "/api/v1/tryons") {
      const key = String(req.headers["idempotency-key"] ?? "");
      const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
      if (body.consent !== true) return error(res, 400, "VALIDATION_ERROR", "consent must be true.");
      if (!images.has(body.personImageId) || !images.has(body.garmentImageId)) {
        return error(res, 422, "IMAGE_REJECTED", "Unknown image id.");
      }
      const existing = byKey.get(key);
      if (existing) {
        const t = tryons.get(existing);
        return json(res, 200, { id: t.id, status: view(t, base).status, pollUrl: `/api/v1/tryons/${t.id}` });
      }
      const t = {
        id: newId("tr"),
        key,
        person: body.personImageId,
        garment: body.garmentImageId,
        createdAt: Date.now(),
        outcome: outcomeFor(key),
      };
      tryons.set(t.id, t);
      byKey.set(key, t.id);
      console.log(`  try-on ${t.id} key=${key} title=${JSON.stringify(body.title ?? "")} outcome=${t.outcome}`);
      return json(res, 202, { id: t.id, status: "pending", pollUrl: `/api/v1/tryons/${t.id}` });
    }
    const m = /^\/api\/v1\/tryons\/([^/]+)$/.exec(p);
    if (req.method === "GET" && m) {
      const t = tryons.get(decodeURIComponent(m[1]));
      if (!t) return error(res, 404, "NOT_FOUND", "Try-on not found.");
      return json(res, 200, view(t, base));
    }
    const r = /^\/results\/([^/]+)$/.exec(p);
    if (req.method === "GET" && r) {
      const t = tryons.get(decodeURIComponent(r[1]));
      if (!t || t.outcome === "failed") return error(res, 404, "NOT_FOUND", "Result not found.");
      const file = images.get(t.outcome === "unchanged" ? t.person : t.garment);
      res.writeHead(200, { "content-type": file.type });
      return res.end(file.bytes);
    }
    return error(res, 404, "NOT_FOUND", "Not found.");
  } catch (err) {
    console.log(`  error ${err instanceof Error ? err.message : String(err)}`);
    return error(res, 500, "SERVER_ERROR", "Fake Clothsy failed.");
  }
});

server.listen(port, "127.0.0.1", () => console.log(`fake-clothsy listening on ${port}`));
