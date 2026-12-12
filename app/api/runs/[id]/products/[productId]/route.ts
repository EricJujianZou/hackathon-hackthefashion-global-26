// Stub from ARCH.md ## API contract. The backend-builder replaces it.
// It returns the contract example with the header x-stub: 1.

import type { UpdateProductResponse } from "@/lib/types";

const example = {
  "product": {
    "productId": "harbour-tee",
    "name": "Harbour Tee",
    "mainImageUrl": "/catalog/harbour-tee-1.jpg",
    "stage": "done",
    "pick": {
      "imageId": "harbour-tee-3",
      "mainKind": "close_up",
      "pickedKind": "ghost_mannequin",
      "replacedMain": true,
      "category": "top",
      "tryonTitle": "Off-white cotton crew-neck T-shirt with a printed red wave graphic",
      "rankedImageIds": [
        "harbour-tee-3"
      ]
    },
    "attempts": [
      {
        "attempt": 1,
        "imageId": "harbour-tee-3",
        "status": "success",
        "startedAt": "2026-12-20T15:43:05.870Z",
        "elapsedMs": 23310,
        "resultUrl": "/api/files/results/run_7Kq2Xw9pLm4z/harbour-tee-1.jpg",
        "verdict": "leave_off",
        "reason": "The wave graphic moved to the sleeve",
        "attributes": [
          {
            "name": "colour",
            "status": "match",
            "note": "Off-white kept"
          },
          {
            "name": "pattern",
            "status": "mismatch",
            "note": "Graphic moved from the chest to the left sleeve"
          },
          {
            "name": "neckline",
            "status": "match",
            "note": "Crew neck"
          },
          {
            "name": "sleeves",
            "status": "match",
            "note": "Short sleeves"
          },
          {
            "name": "length",
            "status": "match",
            "note": "Hip length"
          },
          {
            "name": "details",
            "status": "unclear",
            "note": "Hem stitching too small to see"
          }
        ],
        "failureMessage": null
      }
    ],
    "verdict": "leave_off",
    "reason": "The wave graphic moved to the sleeve",
    "enabled": false,
    "failureMessage": null,
    "retry": null
  }
} satisfies UpdateProductResponse;

export async function PATCH() {
  return Response.json(example, { status: 200, headers: { "x-stub": "1" } });
}
