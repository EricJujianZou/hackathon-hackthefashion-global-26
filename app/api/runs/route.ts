import type { CreateRunResponse } from "@/lib/types";
import { requireAllowance, requireRoomSync } from "@/lib/server/allowance";
import { findProduct } from "@/lib/server/catalog";
import { LIMITS } from "@/lib/server/config";
import { getDb, nowIso } from "@/lib/server/db";
import { ApiFailure, MESSAGES } from "@/lib/server/errors";
import { handle, json, readJson } from "@/lib/server/http";
import { newId } from "@/lib/server/ids";
import { getQueue } from "@/lib/server/queue";
import { usableModel } from "@/lib/server/runs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const badBody = new ApiFailure(400, "bad_request", MESSAGES.badRunBody);
const badList = () => new ApiFailure(400, "bad_request", MESSAGES.pickProducts);

// POST /api/runs: validates the products, the model and the allowance, writes the run with one
// run_products row per product in request order, and hands it to the queue. Returns at once.
export async function POST(req: Request) {
  return handle(req, async (visitor) => {
    const body = await readJson(req, badBody);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw badBody;
    const { modelId, productIds } = body as { modelId?: unknown; productIds?: unknown };
    if (typeof modelId !== "string" || modelId === "") throw badBody;
    if (!Array.isArray(productIds)) throw badList();
    if (productIds.length < 1 || productIds.length > LIMITS.maxProducts) throw badList();
    if (!productIds.every((id): id is string => typeof id === "string" && !!findProduct(id))) throw badList();
    if (new Set(productIds).size !== productIds.length) throw badList();

    if (!usableModel(modelId, visitor)) throw new ApiFailure(404, "not_found", MESSAGES.photoExpired);

    // Fresh Clothsy credit read plus the caps, then the caps again inside the insert transaction.
    await requireAllowance(visitor, productIds.length);
    const db = getDb();
    const runId = newId("run_");
    db.transaction(() => {
      requireRoomSync(visitor, productIds.length);
      if (!usableModel(modelId, visitor)) throw new ApiFailure(404, "not_found", MESSAGES.photoExpired);
      db.prepare("INSERT INTO runs (id, model_id, visitor_id, owner, pinned, created_at) VALUES (?, ?, ?, ?, 0, ?)").run(
        runId,
        modelId,
        visitor.id,
        visitor.owner ? 1 : 0,
        nowIso(),
      );
      const insert = db.prepare("INSERT INTO run_products (run_id, product_id, position, stage) VALUES (?, ?, ?, 'queued')");
      productIds.forEach((productId, position) => insert.run(runId, productId, position));
    })();
    getQueue().kick();
    const res: CreateRunResponse = { runId };
    return json(res, 201);
  });
}
