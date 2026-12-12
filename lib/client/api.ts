// Browser-side calls to the routes in ARCH.md ## API contract.
// Never import lib/server here: it holds the Clothsy key.

import type {
  ApiError,
  ApiErrorCode,
  CatalogResponse,
  CreateModelResponse,
  CreateRunResponse,
  RetryResponse,
  Run,
  UpdateProductResponse,
} from "@/lib/types";

export const NETWORK_MESSAGE = "Could not reach the server. Check your connection.";
export const FALLBACK_MESSAGE = "Something broke on our side. Try again in a minute.";

export class ApiFailure extends Error {
  code: ApiErrorCode | "network";
  status: number;

  constructor(code: ApiErrorCode | "network", status: number, message: string) {
    super(message);
    this.name = "ApiFailure";
    this.code = code;
    this.status = status;
  }
}

function isApiError(value: unknown): value is ApiError {
  if (!value || typeof value !== "object") return false;
  const error = (value as { error?: unknown }).error;
  return (
    !!error &&
    typeof error === "object" &&
    typeof (error as { code?: unknown }).code === "string" &&
    typeof (error as { message?: unknown }).message === "string"
  );
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { cache: "no-store", ...init });
  } catch {
    throw new ApiFailure("network", 0, NETWORK_MESSAGE);
  }

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok) {
    if (isApiError(body)) {
      throw new ApiFailure(body.error.code, response.status, body.error.message);
    }
    throw new ApiFailure("server_error", response.status, FALLBACK_MESSAGE);
  }
  if (body === null) {
    throw new ApiFailure("server_error", response.status, FALLBACK_MESSAGE);
  }
  return body as T;
}

function jsonInit(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  };
}

export function getCatalog(owner?: string | null): Promise<CatalogResponse> {
  const query = owner ? `?owner=${encodeURIComponent(owner)}` : "";
  return request<CatalogResponse>(`/api/catalog${query}`);
}

export function createModel(file: File): Promise<CreateModelResponse> {
  const form = new FormData();
  form.append("file", file);
  form.append("consent", "true");
  return request<CreateModelResponse>("/api/models", { method: "POST", body: form });
}

export function createRun(modelId: string, productIds: string[]): Promise<CreateRunResponse> {
  return request<CreateRunResponse>("/api/runs", jsonInit("POST", { modelId, productIds }));
}

export function getRun(id: string): Promise<Run> {
  return request<Run>(`/api/runs/${encodeURIComponent(id)}`);
}

export function retryProduct(
  runId: string,
  productId: string,
  imageId?: string,
): Promise<RetryResponse> {
  return request<RetryResponse>(
    `/api/runs/${encodeURIComponent(runId)}/products/${encodeURIComponent(productId)}/retry`,
    jsonInit("POST", imageId ? { imageId } : {}),
  );
}

export function updateProduct(
  runId: string,
  productId: string,
  enabled: boolean,
): Promise<UpdateProductResponse> {
  return request<UpdateProductResponse>(
    `/api/runs/${encodeURIComponent(runId)}/products/${encodeURIComponent(productId)}`,
    jsonInit("PATCH", { enabled }),
  );
}

export function exportUrl(runId: string): string {
  return `/api/runs/${encodeURIComponent(runId)}/export.csv`;
}
