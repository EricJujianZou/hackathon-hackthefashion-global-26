// lib/types.ts
// Request and response types for every route under app/api.
// The scaffolder writes this file from ARCH.md. Only the integrator changes it.

/* ---------- Catalogue ---------- */

export interface CatalogImage {
  id: string; // "weekender-2"
  url: string; // "/catalog/weekender-2.jpg", served from public/
  position: number; // 0 is the store's main photo
  width: number;
  height: number;
}

export interface CatalogProduct {
  id: string; // "weekender"
  name: string; // "The Weekender", the store's marketing name
  images: CatalogImage[]; // in position order
}

/* ---------- Reference model ---------- */

export interface ModelPhoto {
  id: string; // "house" or "mdl_q8Zt3nV1xa0P"
  kind: "house" | "visitor";
  url: string; // "/api/files/models/house.jpg"
  consentAt: string; // ISO 8601
  expiresAt: string | null; // visitor photos expire 24 h after upload; null for the house model
}

/* ---------- Live try-on allowance ---------- */

export type LiveBlockReason =
  | "no_key" // CLOTHSY_API_KEY is not set
  | "credits_low" // Clothsy credits are at or under CREDIT_FLOOR
  | "daily_limit" // LIVE_TRYONS_PER_DAY were started in the last 24 h
  | "visitor_limit"; // this visitor started LIVE_TRYONS_PER_VISITOR in the last 24 h

export interface LiveAllowance {
  allowed: boolean;
  remaining: number; // try-ons this visitor can start now (owner: credits minus CREDIT_FLOOR)
  owner: boolean;
  reason: LiveBlockReason | null;
}

/* ---------- GET /api/catalog ---------- */

export interface CatalogResponse {
  products: CatalogProduct[];
  houseModel: ModelPhoto | null; // null until seed/house-model.jpg exists
  live: LiveAllowance;
  pinnedRunId: string | null;
}

/* ---------- POST /api/models ---------- */
// The request is multipart/form-data with two fields:
//   file     JPEG, PNG or WebP, at most 10 MB
//   consent  the string "true"

export interface CreateModelResponse {
  model: ModelPhoto;
}

/* ---------- POST /api/runs ---------- */

export interface CreateRunRequest {
  modelId: string;
  productIds: string[]; // 1 to 12 catalogue ids, no duplicates
}

export interface CreateRunResponse {
  runId: string; // "run_7Kq2Xw9pLm4z"
}

/* ---------- GET /api/runs/{id} ---------- */

export type ImageKind =
  | "on_model"
  | "ghost_mannequin"
  | "hanger"
  | "flat_lay"
  | "close_up"
  | "lifestyle";

export type GarmentCategory = "top" | "bottom" | "dress" | "outerwear";

export interface ImagePick {
  imageId: string; // the photo picked for the first attempt
  mainKind: ImageKind; // kind of the store's main photo (position 0)
  pickedKind: ImageKind;
  replacedMain: boolean; // true when imageId is not the main photo
  category: GarmentCategory;
  tryonTitle: string; // sent as `title` to POST /tryons, at most 120 characters
  rankedImageIds: string[]; // usable photos, best first; a next_image retry takes the next unused one
}

export type ProductStage =
  | "queued" // waiting for the photo pick
  | "picking" // OpenAI is picking the photo and writing the title
  | "waiting" // picked, waiting for a free try-on slot
  | "trying" // the Clothsy try-on is pending
  | "checking" // the result is being compared with the garment
  | "done" // the verdict is set
  | "failed"; // see failureMessage and retry

export type Verdict = "ready" | "fix_image" | "leave_off";

export type AttributeName =
  | "colour"
  | "pattern"
  | "neckline"
  | "sleeves"
  | "length"
  | "details";

export interface CheckAttribute {
  name: AttributeName;
  status: "match" | "mismatch" | "unclear";
  note: string; // "Stripes missing, the shirt is plain navy"
}

export interface Attempt {
  attempt: number; // 1, 2, 3 ...
  imageId: string; // catalogue photo sent as the garment
  status: "pending" | "success" | "failed";
  startedAt: string | null; // ISO, when POST /tryons was sent; null while waiting for a slot
  elapsedMs: number | null; // from startedAt to the poll that saw success or failed
  resultUrl: string | null; // stored copy, "/api/files/results/<runId>/<productId>-<attempt>.jpg"
  verdict: Verdict | null;
  reason: string | null; // one line, null when the verdict is ready
  attributes: CheckAttribute[]; // empty until checked
  failureMessage: string | null; // Clothsy's message or the owner-facing error text
}

export type RetryKind =
  | "pick" // the photo pick failed: run it again, no credit
  | "tryon" // the try-on failed: same photo, new attempt, 1 credit
  | "check" // the check failed: check the stored result again, no credit
  | "next_image"; // verdict fix_image: next photo in rankedImageIds, 1 credit

export interface RunProduct {
  productId: string;
  name: string;
  mainImageUrl: string;
  stage: ProductStage;
  pick: ImagePick | null;
  attempts: Attempt[]; // oldest first; the last one is current
  verdict: Verdict | null; // from the last checked attempt
  reason: string | null; // from the last checked attempt
  enabled: boolean; // switch-on toggle; set to true when a verdict of ready arrives
  failureMessage: string | null; // set when stage is "failed"
  retry: { kind: RetryKind; costsCredit: boolean } | null; // null when no retry is possible
}

export interface Run {
  id: string;
  status: "running" | "done";
  pinned: boolean; // the recorded run every visitor can open
  editable: boolean; // this visitor may retry and toggle (false on the pinned run unless owner)
  model: ModelPhoto;
  createdAt: string;
  finishedAt: string | null;
  serverTime: string; // ISO; the client uses it to correct its clock for elapsed seconds
  products: RunProduct[]; // request order; the client sorts by verdict
}

/* ---------- POST /api/runs/{id}/products/{productId}/retry ---------- */

export interface RetryRequest {
  imageId?: string; // only for next_image; default is the next unused id in rankedImageIds
}

export interface RetryResponse {
  product: RunProduct;
}

/* ---------- PATCH /api/runs/{id}/products/{productId} ---------- */

export interface UpdateProductRequest {
  enabled: boolean;
}

export interface UpdateProductResponse {
  product: RunProduct;
}

/* ---------- GET /api/health ---------- */

export interface HealthResponse {
  ok: true;
}

/* ---------- Errors (every route) ---------- */

export type ApiErrorCode =
  | "bad_request"
  | "consent_required"
  | "photo_rejected"
  | "file_too_large"
  | "unsupported_image"
  | "not_found"
  | "forbidden"
  | "pinned_run"
  | "visitor_limit"
  | "daily_limit"
  | "credits_low"
  | "no_key"
  | "not_finished"
  | "no_retry"
  | "no_image_left"
  | "server_error";

export interface ApiError {
  error: { code: ApiErrorCode; message: string };
}
