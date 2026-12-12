// Opt-in test against the real Clothsy API. It runs only with LIVE=1 and a
// CLOTHSY_API_KEY in .env, and it reads the credit balance only: it starts no
// try-on and spends no credits.
//   LIVE=1 npx vitest run tests/server/clothsy.live.test.ts
import fs from "node:fs";
import { describe, expect, it } from "vitest";

const live = process.env.LIVE === "1";
if (live && fs.existsSync(".env")) process.loadEnvFile(".env");

describe.skipIf(!live)("Clothsy (live)", () => {
  it("reads the credit balance with the server key", async () => {
    const { configureClothsy, getCredits, hasClothsyKey } = await import("@/lib/server/clothsy");
    configureClothsy(undefined);
    expect(hasClothsyKey(), "CLOTHSY_API_KEY is not set").toBe(true);
    const credits = await getCredits({ fresh: true });
    expect(Number.isInteger(credits)).toBe(true);
    expect(credits).toBeGreaterThanOrEqual(0);
  }, 60_000);
});
