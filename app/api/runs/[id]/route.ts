import type { Run } from "@/lib/types";
import { handle, json } from "@/lib/server/http";
import { runView, viewableRun } from "@/lib/server/runs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// GET /api/runs/{id}: the full state of one run, read from SQLite. 404 for an unknown or
// deleted run and for a run on another visitor's photo.
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(req, async (visitor) => {
    const { id } = await ctx.params;
    const { run, model } = viewableRun(id, visitor);
    const body: Run = runView(run, model, visitor);
    return json(body);
  });
}
