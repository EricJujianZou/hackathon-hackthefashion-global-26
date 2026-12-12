// npm run eval:picker
//
// Runs the photo pick (OpenAI) on the 12 catalogue products and compares it with
// tests/fixtures/image-kinds.json: the kind of each photo, the first ranked photo and the
// garment category. Prints one line per product and the totals. Costs 12 OpenAI calls and no
// Clothsy credit; it is not part of `npm test`.
// Run with `tsx --conditions=react-server` so the `server-only` import resolves.
import fs from "node:fs";
import path from "node:path";
import type { ImageKind } from "../lib/types";
import { catalogProducts, imageFilePath } from "../lib/server/catalog";
import { forOpenAI } from "../lib/server/files";
import { pickPhotos } from "../lib/server/openai";
import { buildPick } from "../lib/server/pick";

try {
  process.loadEnvFile(".env");
} catch {
  // no .env: OPENAI_API_KEY must be in the environment
}

interface Fixture {
  kinds: Record<string, ImageKind>;
  categories: Record<string, string>;
}

const fixture = JSON.parse(fs.readFileSync(path.resolve("tests/fixtures/image-kinds.json"), "utf8")) as Fixture;

// The pick's rank tiers (lib/server/pick.ts), assuming the plain studio backgrounds the
// catalogue prompts asked for.
function tier(kind: ImageKind): number {
  if (kind === "on_model" || kind === "ghost_mannequin") return 0;
  if (kind === "hanger") return 1;
  if (kind === "flat_lay") return 3;
  return 9;
}

async function main() {
  let kindsRight = 0;
  let kindsTotal = 0;
  let firstRight = 0;
  let categoryRight = 0;
  const products = catalogProducts();
  for (const product of products) {
    const photos = await Promise.all(product.images.map((img) => forOpenAI(fs.readFileSync(imageFilePath(img)))));
    const out = await pickPhotos(product.name, photos);
    const pick = buildPick(product, out);
    const expectedFirst = [...product.images]
      .filter((img) => tier(fixture.kinds[img.id]) < 9)
      .sort((a, b) => tier(fixture.kinds[a.id]) - tier(fixture.kinds[b.id]) || a.position - b.position)[0]?.id;
    const wrongKinds: string[] = [];
    for (const img of product.images) {
      kindsTotal++;
      const got = pick?.kinds[img.id] ?? out.photos.find((p) => p.index === img.position)?.kind;
      if (got === fixture.kinds[img.id]) kindsRight++;
      else wrongKinds.push(`${img.id} ${got ?? "none"} (expected ${fixture.kinds[img.id]})`);
    }
    const first = pick?.imageId ?? null;
    if (first === expectedFirst) firstRight++;
    if (out.category === fixture.categories[product.id]) categoryRight++;
    console.log(
      [
        product.id.padEnd(16),
        `first ${first ?? "none"}${first === expectedFirst ? "" : ` (expected ${expectedFirst})`}`,
        `category ${out.category}${out.category === fixture.categories[product.id] ? "" : ` (expected ${fixture.categories[product.id]})`}`,
        wrongKinds.length ? `kinds wrong: ${wrongKinds.join("; ")}` : "kinds right",
      ].join("  "),
    );
  }
  console.log(
    `\nkinds ${kindsRight}/${kindsTotal}, first ranked photo ${firstRight}/${products.length}, category ${categoryRight}/${products.length}`,
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
