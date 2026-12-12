// Stub from ARCH.md ## API contract. The backend-builder replaces it.
// It returns the contract example with the header x-stub: 1.

import type { CreateRunResponse } from "@/lib/types";

const example = {
  "runId": "run_7Kq2Xw9pLm4z"
} satisfies CreateRunResponse;

export async function POST() {
  return Response.json(example, { status: 201, headers: { "x-stub": "1" } });
}
