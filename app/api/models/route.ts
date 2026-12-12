// Stub from ARCH.md ## API contract. The backend-builder replaces it.
// It returns the contract example with the header x-stub: 1.

import type { CreateModelResponse } from "@/lib/types";

const example = {
  "model": {
    "id": "mdl_q8Zt3nV1xa0P",
    "kind": "visitor",
    "url": "/api/files/models/mdl_q8Zt3nV1xa0P.jpg",
    "consentAt": "2026-12-20T15:42:07.512Z",
    "expiresAt": "2026-12-21T15:42:07.512Z"
  }
} satisfies CreateModelResponse;

export async function POST() {
  return Response.json(example, { status: 201, headers: { "x-stub": "1" } });
}
