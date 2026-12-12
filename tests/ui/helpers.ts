// Shared helpers for the UI tests: a fetch mock that answers like the API
// contract, and a stand-in for the Umami tracker.

import { vi } from "vitest";
import type { ApiErrorCode } from "@/lib/types";

export interface MockReply {
  status: number;
  body: unknown;
}

export type MockHandler = (
  url: URL,
  method: string,
  init: RequestInit | undefined,
) => MockReply | Promise<MockReply>;

/** Replaces global fetch. Every call goes to `handler` with the parsed URL and method. */
export function mockFetch(handler: MockHandler) {
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    const { status, body } = await handler(url, (init?.method ?? "GET").toUpperCase(), init);
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

export function apiError(code: ApiErrorCode, message: string) {
  return { error: { code, message } };
}

/** The calls that went to fetch, as "METHOD /path?query". */
export function calls(fn: ReturnType<typeof mockFetch>): string[] {
  return fn.mock.calls.map(([input, init]) => {
    const url = new URL(String(input), "http://localhost");
    return `${((init as RequestInit | undefined)?.method ?? "GET").toUpperCase()} ${url.pathname}${url.search}`;
  });
}

/** Installs window.umami with a spy and returns the spy. */
export function mockUmami() {
  const trackSpy = vi.fn();
  (window as unknown as { umami?: { track: typeof trackSpy } }).umami = { track: trackSpy };
  return trackSpy;
}

/** A deep copy, so a test can change a contract example without touching the others. */
export function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
