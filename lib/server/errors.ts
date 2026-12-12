import "server-only";
import type { ApiError, ApiErrorCode } from "@/lib/types";

// Every error body has the shape {"error": {"code", "message"}} (ARCH.md ## API contract).

export const MESSAGES = {
  serverError: "Something broke on our side. Try again in a minute.",
  consentRequired: "Tick the consent box first.",
  addPhoto: "Add a photo.",
  fileTooLarge: "Use a photo under 10 MB.",
  unsupportedImage: "Use a JPEG, PNG or WebP photo.",
  photoRejected: "Use a clear photo of one adult facing the camera, head to hips in frame.",
  pickProducts: "Pick between 1 and 12 products.",
  badRunBody: "Send a modelId and a list of productIds.",
  photoExpired: "That photo has expired. Add it again.",
  runNotFound: "This run does not exist or has expired.",
  productNotFound: "This product is not in this run.",
  forbidden: "Only the person who started this run can change it.",
  pinnedRun: "This is the recorded run. Start your own check to retry.",
  noRetry: "Nothing to retry on this product.",
  noImageLeft: "Every photo of this product has been tried.",
  sendEnabled: "Send enabled as true or false.",
  notFinished: "Wait for the check to finish.",
  fileNotFound: "File not found.",
  creditsLow: "Live try-ons are paused. Open the recorded run instead.",
  noKey: "Live try-ons are off. Open the recorded run instead.",
  dailyLimit: "Today's live try-ons are used up. Open the recorded run instead.",
} as const;

export function visitorLimitMessage(remaining: number): string {
  if (remaining <= 0) return "You have used all your try-ons for today.";
  return `You can start ${remaining} more try-on${remaining === 1 ? "" : "s"} today.`;
}

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export function errorResponse(status: number, code: ApiErrorCode, message: string, headers?: HeadersInit): Response {
  const body: ApiError = { error: { code, message } };
  return Response.json(body, { status, headers });
}

export function failureResponse(err: unknown): Response {
  if (err instanceof ApiFailure) return errorResponse(err.status, err.code, err.message);
  console.error("[api]", err);
  return errorResponse(500, "server_error", MESSAGES.serverError);
}
