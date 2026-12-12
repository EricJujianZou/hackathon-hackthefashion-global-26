import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { configureClothsy, getCredits } from "@/lib/server/clothsy";
import { jsonResponse, setupEnv } from "./helpers";

// CLOTHSY_BASE_URL (added by the integrator for e2e/run-local.sh) must stay optional:
// unset, every call goes to the Clothsy API with the server key; set, calls go to that host.

interface Call {
  url: string;
  auth: string | null;
}

let calls: Call[];

function recordingFetch() {
  return async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, auth: new Headers(init?.headers).get("authorization") });
    return jsonResponse({ credits: 7, scope: "tryon" });
  };
}

beforeEach(() => {
  setupEnv();
  calls = [];
  configureClothsy({ fetch: recordingFetch(), retryDelayMs: 1 });
});

afterEach(() => {
  delete process.env.CLOTHSY_BASE_URL;
  configureClothsy(undefined);
});

describe("Clothsy client base URL", () => {
  it("calls the Clothsy API with the server key when CLOTHSY_BASE_URL is unset", async () => {
    expect(await getCredits({ fresh: true })).toBe(7);
    expect(calls).toEqual([
      { url: "https://api.clothsyai.fabricvton.com/api/v1/account", auth: "Bearer test-clothsy-key" },
    ]);
  });

  it("calls CLOTHSY_BASE_URL when it is set", async () => {
    process.env.CLOTHSY_BASE_URL = "http://127.0.0.1:37919/api/v1/";
    expect(await getCredits({ fresh: true })).toBe(7);
    expect(calls.map((c) => c.url)).toEqual(["http://127.0.0.1:37919/api/v1/account"]);
  });

  it("builds a new client when CLOTHSY_BASE_URL changes, not the cached one", async () => {
    await getCredits({ fresh: true });
    process.env.CLOTHSY_BASE_URL = "http://127.0.0.1:37919/api/v1";
    await getCredits({ fresh: true });
    delete process.env.CLOTHSY_BASE_URL;
    await getCredits({ fresh: true });
    expect(calls.map((c) => new URL(c.url).host)).toEqual([
      "api.clothsyai.fabricvton.com",
      "127.0.0.1:37919",
      "api.clothsyai.fabricvton.com",
    ]);
  });

  it("treats a blank CLOTHSY_BASE_URL as unset", async () => {
    process.env.CLOTHSY_BASE_URL = "   ";
    await getCredits({ fresh: true });
    expect(new URL(calls[0].url).host).toBe("api.clothsyai.fabricvton.com");
  });
});
