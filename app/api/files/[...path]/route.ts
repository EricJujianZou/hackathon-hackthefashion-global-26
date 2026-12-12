import { handle } from "@/lib/server/http";
import { servedFile } from "@/lib/server/serve";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// GET /api/files/{path}: stored model photos and try-on results from DATA_DIR. Result bytes
// are sent exactly as stored, so the AI label metadata from Clothsy stays in the file.
export async function GET(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  return handle(req, async (visitor) => {
    const { path } = await ctx.params;
    const file = servedFile(path ?? [], new URL(req.url).pathname, visitor);
    return new Response(new Uint8Array(file.bytes), {
      status: 200,
      headers: { "Content-Type": file.contentType, "Cache-Control": "private, max-age=86400, immutable" },
    });
  });
}
