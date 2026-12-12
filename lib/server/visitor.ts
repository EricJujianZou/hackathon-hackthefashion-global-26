import "server-only";
import crypto from "node:crypto";
import { config } from "./config";

// Cookies (ARCH.md ## API contract):
//   pf_visitor  random 16-byte id, httpOnly, SameSite=Lax, 1 year, set by the first response without one
//   pf_owner    HMAC-SHA256 of "owner" keyed with OWNER_TOKEN, httpOnly, SameSite=Lax, 30 days

export interface Visitor {
  id: string;
  isNew: boolean;
  owner: boolean;
  secure: boolean;
}

const VISITOR_RE = /^[0-9a-f]{32}$/;

export function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const name = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (!name || name in out) continue;
    try {
      out[name] = decodeURIComponent(value);
    } catch {
      out[name] = value;
    }
  }
  return out;
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) {
    // compare against itself so the time does not depend on where the strings differ
    crypto.timingSafeEqual(ab, ab);
    return false;
  }
  return crypto.timingSafeEqual(ab, bb);
}

export function ownerCookieValue(): string | null {
  const token = config.ownerToken();
  if (!token) return null;
  return crypto.createHmac("sha256", token).update("owner").digest("hex");
}

export function ownerTokenMatches(candidate: string | null | undefined): boolean {
  const token = config.ownerToken();
  if (!token || !candidate) return false;
  return safeEqual(candidate, token);
}

function isSecure(req: Request): boolean {
  const proto = req.headers.get("x-forwarded-proto");
  if (proto) return proto.split(",")[0].trim() === "https";
  try {
    return new URL(req.url).protocol === "https:";
  } catch {
    return false;
  }
}

export function getVisitor(req: Request): Visitor {
  const cookies = parseCookies(req.headers.get("cookie"));
  const existing = cookies.pf_visitor;
  const expected = ownerCookieValue();
  const owner = !!expected && !!cookies.pf_owner && safeEqual(cookies.pf_owner, expected);
  if (existing && VISITOR_RE.test(existing)) return { id: existing, isNew: false, owner, secure: isSecure(req) };
  return { id: crypto.randomBytes(16).toString("hex"), isNew: true, owner, secure: isSecure(req) };
}

function cookie(name: string, value: string, maxAgeSeconds: number, secure: boolean): string {
  return `${name}=${value}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

// Adds the Set-Cookie headers a response needs: pf_visitor when the request had none,
// pf_owner when setOwner is true.
export function withCookies(res: Response, visitor: Visitor, opts: { setOwner?: boolean } = {}): Response {
  if (visitor.isNew) res.headers.append("Set-Cookie", cookie("pf_visitor", visitor.id, 365 * 24 * 3600, visitor.secure));
  if (opts.setOwner) {
    const value = ownerCookieValue();
    if (value) res.headers.append("Set-Cookie", cookie("pf_owner", value, 30 * 24 * 3600, visitor.secure));
  }
  return res;
}
