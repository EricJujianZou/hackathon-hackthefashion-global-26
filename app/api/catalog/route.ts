// Stub from ARCH.md ## API contract. The backend-builder replaces it.
// It returns the contract example with the header x-stub: 1.

import type { CatalogResponse } from "@/lib/types";

const example = {
  "products": [
    {
      "id": "weekender",
      "name": "The Weekender",
      "images": [
        {
          "id": "weekender-1",
          "url": "/catalog/weekender-1.jpg",
          "position": 0,
          "width": 1024,
          "height": 1536
        },
        {
          "id": "weekender-2",
          "url": "/catalog/weekender-2.jpg",
          "position": 1,
          "width": 1024,
          "height": 1536
        },
        {
          "id": "weekender-3",
          "url": "/catalog/weekender-3.jpg",
          "position": 2,
          "width": 1024,
          "height": 1536
        }
      ]
    },
    {
      "id": "sunday-dot",
      "name": "Sunday Dot Dress",
      "images": [
        {
          "id": "sunday-dot-1",
          "url": "/catalog/sunday-dot-1.jpg",
          "position": 0,
          "width": 1024,
          "height": 1536
        },
        {
          "id": "sunday-dot-2",
          "url": "/catalog/sunday-dot-2.jpg",
          "position": 1,
          "width": 1024,
          "height": 1536
        }
      ]
    }
  ],
  "houseModel": {
    "id": "house",
    "kind": "house",
    "url": "/api/files/models/house.jpg",
    "consentAt": "2026-12-14T18:20:00.000Z",
    "expiresAt": null
  },
  "live": {
    "allowed": true,
    "remaining": 4,
    "owner": false,
    "reason": null
  },
  "pinnedRunId": "run_Pn4dRc2026aa"
} satisfies CatalogResponse;

export async function GET() {
  return Response.json(example, { status: 200, headers: { "x-stub": "1" } });
}
