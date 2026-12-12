// Stub from ARCH.md ## API contract. The backend-builder replaces it.
// It returns the contract example with the header x-stub: 1.

import type { Run } from "@/lib/types";

const example = {
  "id": "run_7Kq2Xw9pLm4z",
  "status": "running",
  "pinned": false,
  "editable": true,
  "model": {
    "id": "mdl_q8Zt3nV1xa0P",
    "kind": "visitor",
    "url": "/api/files/models/mdl_q8Zt3nV1xa0P.jpg",
    "consentAt": "2026-12-20T15:42:07.512Z",
    "expiresAt": "2026-12-21T15:42:07.512Z"
  },
  "createdAt": "2026-12-20T15:42:31.004Z",
  "finishedAt": null,
  "serverTime": "2026-12-20T15:43:20.118Z",
  "products": [
    {
      "productId": "weekender",
      "name": "The Weekender",
      "mainImageUrl": "/catalog/weekender-1.jpg",
      "stage": "done",
      "pick": {
        "imageId": "weekender-2",
        "mainKind": "flat_lay",
        "pickedKind": "ghost_mannequin",
        "replacedMain": true,
        "category": "top",
        "tryonTitle": "Navy and white striped cotton long-sleeve shirt",
        "rankedImageIds": [
          "weekender-2",
          "weekender-1"
        ]
      },
      "attempts": [
        {
          "attempt": 1,
          "imageId": "weekender-2",
          "status": "success",
          "startedAt": "2026-12-20T15:42:38.220Z",
          "elapsedMs": 21400,
          "resultUrl": "/api/files/results/run_7Kq2Xw9pLm4z/weekender-1.jpg",
          "verdict": "ready",
          "reason": null,
          "attributes": [
            {
              "name": "colour",
              "status": "match",
              "note": "Navy and white kept"
            },
            {
              "name": "pattern",
              "status": "match",
              "note": "Vertical stripes kept at the same width"
            },
            {
              "name": "neckline",
              "status": "match",
              "note": "Button-down collar"
            },
            {
              "name": "sleeves",
              "status": "match",
              "note": "Long sleeves"
            },
            {
              "name": "length",
              "status": "match",
              "note": "Hip length"
            },
            {
              "name": "details",
              "status": "unclear",
              "note": "Chest pocket hidden by the arm"
            }
          ],
          "failureMessage": null
        }
      ],
      "verdict": "ready",
      "reason": null,
      "enabled": true,
      "failureMessage": null,
      "retry": null
    },
    {
      "productId": "sunday-dot",
      "name": "Sunday Dot Dress",
      "mainImageUrl": "/catalog/sunday-dot-1.jpg",
      "stage": "done",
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
        }
      ],
      "verdict": "fix_image",
      "reason": "Dots came out as a plain black dress",
      "enabled": false,
      "failureMessage": null,
      "retry": {
        "kind": "next_image",
        "costsCredit": true
      }
    },
    {
      "productId": "harbour-tee",
      "name": "Harbour Tee",
      "mainImageUrl": "/catalog/harbour-tee-1.jpg",
      "stage": "trying",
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
          "status": "pending",
          "startedAt": "2026-12-20T15:43:05.870Z",
          "elapsedMs": null,
          "resultUrl": null,
          "verdict": null,
          "reason": null,
          "attributes": [],
          "failureMessage": null
        }
      ],
      "verdict": null,
      "reason": null,
      "enabled": false,
      "failureMessage": null,
      "retry": null
    }
  ]
} satisfies Run;

export async function GET() {
  return Response.json(example, { status: 200, headers: { "x-stub": "1" } });
}
