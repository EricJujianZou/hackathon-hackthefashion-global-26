import { exportCsv } from "@/lib/server/export";
import { handle } from "@/lib/server/http";
import { viewableRun } from "@/lib/server/runs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// GET /api/runs/{id}/export.csv: the switch-on list for the store, one row per product.
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(req, async (visitor) => {
    const { id } = await ctx.params;
    const { run } = viewableRun(id, visitor);
    return new Response(exportCsv(run.id), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="preflight-${run.id}.csv"`,
      },
    });
  });
}
