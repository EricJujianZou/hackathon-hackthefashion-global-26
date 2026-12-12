import type { UpdateProductResponse } from "@/lib/types";
import { getDb } from "@/lib/server/db";
import { ApiFailure, MESSAGES } from "@/lib/server/errors";
import { handle, json, readJson } from "@/lib/server/http";
import { editableProduct, loadProduct } from "@/lib/server/runs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const badBody = new ApiFailure(400, "bad_request", MESSAGES.sendEnabled);

// PATCH /api/runs/{id}/products/{productId}: switches a finished product on or off for the
// export. Whoever may edit the run may switch on a product with any verdict.
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string; productId: string }> }) {
  return handle(req, async (visitor) => {
    const { id, productId } = await ctx.params;
    const body = await readJson(req, badBody);
    const enabled = body && typeof body === "object" ? (body as { enabled?: unknown }).enabled : undefined;
    if (typeof enabled !== "boolean") throw badBody;

    const { run, row } = editableProduct(id, productId, visitor);
    if (row.stage !== "done") throw new ApiFailure(409, "not_finished", MESSAGES.notFinished);
    getDb()
      .prepare("UPDATE run_products SET enabled = ? WHERE run_id = ? AND product_id = ?")
      .run(enabled ? 1 : 0, run.id, productId);
    const res: UpdateProductResponse = { product: loadProduct(run.id, productId)! };
    return json(res);
  });
}
