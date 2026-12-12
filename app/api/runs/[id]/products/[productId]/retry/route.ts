// Stub from ARCH.md ## API contract. The backend-builder replaces it.
// It returns the contract example with the header x-stub: 1.

import type { RetryResponse } from "@/lib/types";

const example = {
  "product": {
    "productId": "sunday-dot",
    "name": "Sunday Dot Dress",
    "mainImageUrl": "/catalog/sunday-dot-1.jpg",
    "stage": "waiting",
    "pick": {
      "imageId": "sunday-dot-1",
      "mainKind": "ghost_mannequin",
      "pickedKind": "ghost_mannequin",
      "replacedMain": false,
      "category": "dress",
      "tryonTitle": "Black midi dress with small white polka dots",
      "rankedImageIds": [
        "sunday-dot-1",
        "sunday-dot-2"
      ]
    },
    "attempts": [
      {
        "attempt": 1,
        "imageId": "sunday-dot-1",
        "status": "success",
        "startedAt": "2026-12-20T15:42:39.010Z",
        "elapsedMs": 26050,
        "resultUrl": "/api/files/results/run_7Kq2Xw9pLm4z/sunday-dot-1.jpg",
        "verdict": "fix_image",
        "reason": "Dots came out as a plain black dress",
        "attributes": [
          {
            "name": "colour",
            "status": "match",
            "note": "Black kept"
          },
          {
            "name": "pattern",
            "status": "mismatch",
            "note": "White dots missing"
          },
          {
            "name": "neckline",
            "status": "match",
            "note": "Round neck"
          },
          {
            "name": "sleeves",
            "status": "match",
            "note": "Short sleeves"
          },
          {
            "name": "length",
            "status": "match",
            "note": "Mid-calf"
          },
          {
            "name": "details",
            "status": "match",
            "note": "Tie belt kept"
          }
        ],
        "failureMessage": null
      },
      {
        "attempt": 2,
        "imageId": "sunday-dot-2",
        "status": "pending",
        "startedAt": null,
        "elapsedMs": null,
        "resultUrl": null,
        "verdict": null,
        "reason": null,
        "attributes": [],
        "failureMessage": null
      }
    ],
    "verdict": "fix_image",
    "reason": "Dots came out as a plain black dress",
    "enabled": false,
    "failureMessage": null,
    "retry": null
  }
} satisfies RetryResponse;

export async function POST() {
  return Response.json(example, { status: 202, headers: { "x-stub": "1" } });
}
