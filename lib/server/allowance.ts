import "server-only";
import type { LiveAllowance } from "@/lib/types";
import { getCredits, hasClothsyKey } from "./clothsy";
import { config } from "./config";
import { getDb } from "./db";
import { ApiFailure, MESSAGES, visitorLimitMessage } from "./errors";
import type { Visitor } from "./visitor";

// Live try-on allowance (ARCH.md ## Data model, last paragraphs).
// Counted: attempts of non-owner runs with status pending or success that started in the last
// 24 h, plus attempts still waiting for a slot and products still waiting for their pick, so a
// visitor cannot open several runs at once to get past the cap. Failed try-ons are refunded by
// Clothsy and do not count.

const DAY_MS = 24 * 3_600_000;

export function usedTryons(visitorId: string | null): number {
  const db = getDb();
  const since = new Date(Date.now() - DAY_MS).toISOString();
  const visitorClause = visitorId ? "AND r.visitor_id = @visitor" : "";
  const params = { since, visitor: visitorId };
  const attempts = db
    .prepare(
      `SELECT COUNT(*) AS n FROM attempts a JOIN runs r ON r.id = a.run_id
       WHERE r.owner = 0 ${visitorClause} AND a.status IN ('pending', 'success')
         AND (a.started_at >= @since OR a.started_at IS NULL)`,
    )
    .get(params) as { n: number };
  const unpicked = db
    .prepare(
      `SELECT COUNT(*) AS n FROM run_products p JOIN runs r ON r.id = p.run_id
       WHERE r.owner = 0 ${visitorClause} AND p.stage IN ('queued', 'picking')`,
    )
    .get(params) as { n: number };
  return attempts.n + unpicked.n;
}

export async function getAllowance(visitor: Visitor, opts: { fresh?: boolean } = {}): Promise<LiveAllowance> {
  const owner = visitor.owner;
  const blocked = (reason: LiveAllowance["reason"]): LiveAllowance => ({ allowed: false, remaining: 0, owner, reason });
  if (!hasClothsyKey()) return blocked("no_key");
  let credits: number;
  try {
    credits = await getCredits({ fresh: opts.fresh });
  } catch (err) {
    console.error("[allowance] Clothsy GET /account failed:", err instanceof Error ? err.message : err);
    return blocked("credits_low");
  }
  const floor = config.creditFloor();
  const creditRoom = credits - floor;
  if (creditRoom <= 0) return blocked("credits_low");
  if (owner) return { allowed: true, remaining: creditRoom, owner, reason: null };
  const dailyRoom = config.perDay() - usedTryons(null);
  if (dailyRoom <= 0) return blocked("daily_limit");
  const visitorRoom = config.perVisitor() - usedTryons(visitor.id);
  if (visitorRoom <= 0) return blocked("visitor_limit");
  return { allowed: true, remaining: Math.min(creditRoom, dailyRoom, visitorRoom), owner, reason: null };
}

/**
 * The daily and visitor caps again, with no await, so a caller can run it in the same SQLite
 * transaction as its insert: two requests from one visitor cannot both pass the cap.
 */
export function requireRoomSync(visitor: Visitor, count: number): void {
  if (visitor.owner) return;
  const dailyRoom = config.perDay() - usedTryons(null);
  if (dailyRoom <= 0) throw new ApiFailure(503, "daily_limit", MESSAGES.dailyLimit);
  const visitorRoom = config.perVisitor() - usedTryons(visitor.id);
  const room = Math.min(dailyRoom, visitorRoom);
  if (count > room) throw new ApiFailure(403, "visitor_limit", visitorLimitMessage(Math.max(0, room)));
}

/** Throws the contract error when the visitor cannot start `count` try-ons now. */
export async function requireAllowance(visitor: Visitor, count: number): Promise<LiveAllowance> {
  const live = await getAllowance(visitor, { fresh: true });
  if (!live.allowed) {
    if (live.reason === "no_key") throw new ApiFailure(503, "no_key", MESSAGES.noKey);
    if (live.reason === "daily_limit") throw new ApiFailure(503, "daily_limit", MESSAGES.dailyLimit);
    if (live.reason === "visitor_limit") throw new ApiFailure(403, "visitor_limit", visitorLimitMessage(0));
    throw new ApiFailure(503, "credits_low", MESSAGES.creditsLow);
  }
  if (count > live.remaining) throw new ApiFailure(403, "visitor_limit", visitorLimitMessage(live.remaining));
  return live;
}
