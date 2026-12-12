import type { RetryKind, RetryResponse } from "@/lib/types";
import { requireAllowance, requireRoomSync } from "@/lib/server/allowance";
import { getDb } from "@/lib/server/db";
import { ApiFailure, MESSAGES } from "@/lib/server/errors";
import { handle, json, readJson } from "@/lib/server/http";
import { getQueue } from "@/lib/server/queue";
import {
  addAttempt,
  attemptRows,
  editableProduct,
  loadProduct,
  productRow,
  refreshRunStatus,
  retryFor,
  storedPick,
  unusedImageIds,
} from "@/lib/server/runs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const badBody = new ApiFailure(400, "bad_request", "Send imageId as a photo id, or no body.");
const noRetry = () => new ApiFailure(409, "no_retry", MESSAGES.noRetry);
const noImageLeft = () => new ApiFailure(409, "no_image_left", MESSAGES.noImageLeft);

/** The photo a next_image retry uses: the requested one when unused, else the next unused one in rank order. */
function nextImage(runId: string, productId: string, requested: string | undefined): string {
  const row = productRow(runId, productId);
  const unused = row ? unusedImageIds(storedPick(row), attemptRows(runId, productId)) : [];
  if (requested !== undefined) {
    if (!unused.includes(requested)) throw noImageLeft();
    return requested;
  }
  if (unused.length === 0) throw noImageLeft();
  return unused[0];
}

// POST /api/runs/{id}/products/{productId}/retry: runs the step that retry.kind names and
// returns at once; the queue does the work.
//   pick        the photo pick again, no credit
//   tryon       a new attempt with the same photo, 1 credit
//   check       the stored result checked again, no credit
//   next_image  a new attempt with the next unused photo in rankedImageIds, 1 credit
export async function POST(req: Request, ctx: { params: Promise<{ id: string; productId: string }> }) {
  return handle(req, async (visitor) => {
    const { id, productId } = await ctx.params;
    const body = await readJson(req, badBody, {});
    if (!body || typeof body !== "object" || Array.isArray(body)) throw badBody;
    const requested = (body as { imageId?: unknown }).imageId;
    if (requested !== undefined && typeof requested !== "string") throw badBody;

    const { run, row, attempts } = editableProduct(id, productId, visitor);
    const retry = retryFor(row, attempts);
    if (!retry) throw noRetry();
    if (retry.kind === "next_image") nextImage(run.id, productId, requested);
    if (retry.costsCredit) await requireAllowance(visitor, 1);

    // Checked again with no await in between, so two quick presses start one retry, not two.
    const db = getDb();
    db.transaction(() => {
      const fresh = productRow(run.id, productId);
      const freshAttempts = attemptRows(run.id, productId);
      const again = fresh ? retryFor(fresh, freshAttempts) : null;
      if (!fresh || !again || again.kind !== retry.kind) throw noRetry();
      if (again.costsCredit) requireRoomSync(visitor, 1);
      const kind: RetryKind = again.kind;
      if (kind === "pick") {
        db.prepare(
          `UPDATE run_products SET stage = 'queued', pick_json = NULL, failed_step = NULL, failure_message = NULL
           WHERE run_id = ? AND product_id = ?`,
        ).run(run.id, productId);
      } else if (kind === "check") {
        db.prepare(
          "UPDATE run_products SET stage = 'checking', failed_step = NULL, failure_message = NULL WHERE run_id = ? AND product_id = ?",
        ).run(run.id, productId);
      } else if (kind === "tryon") {
        const last = freshAttempts[freshAttempts.length - 1];
        const imageId = last?.image_id ?? storedPick(fresh)?.imageId;
        if (!imageId) throw noRetry();
        addAttempt(run.id, productId, imageId);
      } else {
        addAttempt(run.id, productId, nextImage(run.id, productId, requested));
      }
      refreshRunStatus(run.id);
    })();
    getQueue().kick();
    const res: RetryResponse = { product: loadProduct(run.id, productId)! };
    return json(res, 202);
  });
}
