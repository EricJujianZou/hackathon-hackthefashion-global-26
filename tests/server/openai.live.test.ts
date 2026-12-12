// Opt-in test against the real OpenAI API. It runs only with LIVE=1 and an
// OPENAI_API_KEY in .env. It sends the photos of one catalog product to the
// photo picker (one model call, a few cents).
//   LIVE=1 npx vitest run tests/server/openai.live.test.ts
import fs from "node:fs";
import { describe, expect, it } from "vitest";

const live = process.env.LIVE === "1";
if (live && fs.existsSync(".env")) process.loadEnvFile(".env");

describe.skipIf(!live)("OpenAI (live)", () => {
  it("labels and ranks the photos of a catalog product", async () => {
    expect(process.env.OPENAI_API_KEY, "OPENAI_API_KEY is not set").toBeTruthy();
    const { catalogProducts, imageFilePath } = await import("@/lib/server/catalog");
    const { pickPhotos } = await import("@/lib/server/openai");
    const product = catalogProducts()[0];
    const photos = product.images.map((image) => fs.readFileSync(imageFilePath(image)));

    const out = await pickPhotos(product.name, photos);

    expect(out.photos).toHaveLength(photos.length);
    expect(["top", "bottom", "dress", "outerwear"]).toContain(out.category);
    expect(out.tryonTitle.length).toBeGreaterThan(0);
    for (const i of out.rankedIndexes) expect(i).toBeGreaterThanOrEqual(0);
    for (const i of out.rankedIndexes) expect(i).toBeLessThan(photos.length);
  }, 90_000);
});
