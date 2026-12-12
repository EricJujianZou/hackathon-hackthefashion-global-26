import type { HealthResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  const body: HealthResponse = { ok: true };
  return Response.json(body);
}
