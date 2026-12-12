// Makes the 12 fictional catalogue products once with gpt-image-2 and writes:
//   public/catalog/<productId>-<n>.jpg   the photos, 1024 x 1536 JPEG
//   lib/server/catalog.json              ids, names, photo urls and sizes (no photo kinds)
//   tests/fixtures/image-kinds.json      the kind asked for in each prompt, used to test the pick
//
// Run: set -a; . ./.env; set +a; npx tsx scripts/make-catalog.ts
// Files that already exist are kept, so a stopped run can be started again.
// Each product's first generated photo is the reference for its other photos
// (images.edit), so the garment looks the same in every photo of one product.

import fs from "node:fs";
import path from "node:path";
import OpenAI, { toFile } from "openai";
import sharp from "sharp";

type Kind = "on_model" | "ghost_mannequin" | "hanger" | "flat_lay" | "close_up" | "lifestyle";

interface PhotoSpec {
  kind: Kind;
  // generated first, without a reference; every other photo of the product is an edit of it
  base?: boolean;
}

interface ProductSpec {
  id: string;
  name: string;
  category: "top" | "bottom" | "dress" | "outerwear";
  garment: string; // exact description reused in every prompt of the product
  photos: PhotoSpec[]; // position order; position 0 is the store's main photo
}

const PRODUCTS: ProductSpec[] = [
  {
    id: "weekender",
    name: "The Weekender",
    category: "top",
    garment:
      "a long-sleeve button-down shirt in cotton oxford with fine vertical navy and white stripes about 3 mm wide, a button-down collar, white buttons and one chest pocket on the left",
    photos: [{ kind: "flat_lay" }, { kind: "ghost_mannequin", base: true }, { kind: "close_up" }],
  },
  {
    id: "sunday-dot",
    name: "Sunday Dot Dress",
    category: "dress",
    garment:
      "a black midi dress with small white polka dots, a round neck, short sleeves, a tie belt at the waist and a hem at mid-calf",
    photos: [{ kind: "ghost_mannequin", base: true }, { kind: "on_model" }],
  },
  {
    id: "harbour-tee",
    name: "Harbour Tee",
    category: "top",
    garment:
      "an off-white cotton crew-neck T-shirt with short sleeves and one printed red wave graphic, about 15 cm wide, in the centre of the chest",
    photos: [{ kind: "close_up" }, { kind: "lifestyle" }, { kind: "ghost_mannequin", base: true }],
  },
  {
    id: "marlow-cardigan",
    name: "Marlow Cardigan",
    category: "top",
    garment:
      "a cream chunky-knit V-neck cardigan with long sleeves, ribbed cuffs and hem, and five round dark brown wooden buttons that contrast with the cream knit",
    photos: [{ kind: "ghost_mannequin", base: true }, { kind: "hanger" }, { kind: "close_up" }],
  },
  {
    id: "tidal-skirt",
    name: "Tidal Wrap Skirt",
    category: "bottom",
    garment:
      "an olive green midi wrap skirt with an asymmetric hem that is knee length on the left side and mid-calf on the right side, with a side tie",
    photos: [{ kind: "on_model" }, { kind: "flat_lay", base: true }],
  },
  {
    id: "veil-blouse",
    name: "Veil Blouse",
    category: "top",
    garment:
      "a black sheer chiffon blouse with long sheer sleeves and a high round neck, worn over an opaque black camisole layer that shows through the sheer fabric",
    photos: [{ kind: "ghost_mannequin", base: true }, { kind: "on_model" }, { kind: "close_up" }],
  },
  {
    id: "city-trench",
    name: "City Trench",
    category: "outerwear",
    garment:
      "a beige cotton gabardine double-breasted trench coat with a wide collar, epaulettes, a self belt at the waist and a hem just above the knee",
    photos: [{ kind: "on_model" }, { kind: "ghost_mannequin", base: true }, { kind: "hanger" }],
  },
  {
    id: "ridge-jeans",
    name: "Ridge Straight Jeans",
    category: "bottom",
    garment:
      "mid-blue denim straight-leg jeans with a high waist, five pockets, copper rivets and a full-length hem",
    photos: [{ kind: "ghost_mannequin", base: true }, { kind: "flat_lay" }],
  },
  {
    id: "picnic-gingham",
    name: "Picnic Gingham Shirt",
    category: "top",
    garment:
      "a short-sleeve camp-collar shirt in small red and white gingham check, about 5 mm squares, with white buttons",
    photos: [{ kind: "ghost_mannequin", base: true }, { kind: "on_model" }],
  },
  {
    id: "alpine-puffer",
    name: "Alpine Puffer",
    category: "outerwear",
    garment:
      "a forest green quilted puffer jacket with horizontal channels about 8 cm apart, a stand collar, a full front zip and hip length",
    photos: [{ kind: "ghost_mannequin", base: true }, { kind: "on_model" }, { kind: "lifestyle" }],
  },
  {
    id: "coast-linen",
    name: "Coast Linen Trousers",
    category: "bottom",
    garment:
      "sand-coloured wide-leg linen trousers with an elastic waist, a white drawstring and ankle-length legs",
    photos: [{ kind: "on_model" }, { kind: "hanger", base: true }],
  },
  {
    id: "rosa-slip",
    name: "Rosa Slip Dress",
    category: "dress",
    garment:
      "a dusty pink satin bias-cut slip dress with thin straps, a cowl neckline and a hem at mid-calf",
    photos: [{ kind: "hanger", base: true }, { kind: "on_model" }],
  },
];

const KIND_PROMPT: Record<Kind, string> = {
  ghost_mannequin:
    "Ghost mannequin product photo: the garment alone, shaped as if worn by an invisible body, front view, whole garment in frame, on a plain light grey studio background, soft even light.",
  on_model:
    "On-model product photo: one fictional adult model wearing the garment, front view, standing straight, the whole garment visible, plain off-white studio wall, soft even light. Other clothes are plain and neutral so the garment is the only feature.",
  hanger:
    "Hanger product photo: the garment on a plain wooden hanger against a plain white wall, front view, whole garment in frame, soft even light.",
  flat_lay:
    "Flat-lay product photo: the garment laid flat on a light wooden floor, seen from directly above, whole garment in frame, slightly creased as if just unfolded.",
  close_up:
    "Close-up detail photo: a tight crop of the garment that shows only the fabric texture and one detail; the whole garment is not visible.",
  lifestyle:
    "Lifestyle photo: the garment folded on a chair in a sunlit living room with plants and a coffee cup, the room is the main subject and the garment is only partly visible.",
};

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const OUT_DIR = path.join(ROOT, "public", "catalog");
const SIZE = "1024x1536";
const MODEL = process.env.CATALOG_IMAGE_MODEL || "gpt-image-2";

function prompt(product: ProductSpec, kind: Kind): string {
  return [
    `E-commerce catalogue photo for a small online clothing store. The garment is ${product.garment}.`,
    KIND_PROMPT[kind],
    "Photographic, natural colours, no text, no logos, no watermark, no props other than the ones named.",
  ].join(" ");
}

async function toJpeg(b64: string, file: string): Promise<void> {
  const buf = Buffer.from(b64, "base64");
  await sharp(buf).resize(1024, 1536, { fit: "cover" }).jpeg({ quality: 86, mozjpeg: true }).toFile(file);
}

async function makeProduct(openai: OpenAI, product: ProductSpec): Promise<void> {
  const baseIndex = product.photos.findIndex((p) => p.base);
  if (baseIndex < 0) throw new Error(`${product.id} has no base photo`);
  const order = [baseIndex, ...product.photos.map((_, i) => i).filter((i) => i !== baseIndex)];
  const basePath = path.join(OUT_DIR, `${product.id}-${baseIndex + 1}.jpg`);

  for (const i of order) {
    const kind = product.photos[i].kind;
    const file = path.join(OUT_DIR, `${product.id}-${i + 1}.jpg`);
    if (fs.existsSync(file)) continue;
    const started = Date.now();
    let b64: string | undefined;
    if (i === baseIndex) {
      const res = await openai.images.generate({ model: MODEL, prompt: prompt(product, kind), size: SIZE, quality: "medium", n: 1 });
      b64 = res.data?.[0]?.b64_json ?? undefined;
    } else {
      const ref = await toFile(fs.readFileSync(basePath), path.basename(basePath), { type: "image/jpeg" });
      const res = await openai.images.edit({
        model: MODEL,
        image: ref,
        prompt: `Use the garment in the reference photo exactly: same colours, pattern, cut and details. ${prompt(product, kind)}`,
        size: SIZE,
        quality: "medium",
        n: 1,
      });
      b64 = res.data?.[0]?.b64_json ?? undefined;
    }
    if (!b64) throw new Error(`${product.id}-${i + 1}: no image in the response`);
    await toJpeg(b64, file);
    console.log(`${product.id}-${i + 1} ${kind} ${((Date.now() - started) / 1000).toFixed(1)} s`);
  }
}

async function writeIndexes(): Promise<void> {
  const products = [];
  const kinds: Record<string, Kind> = {};
  for (const p of PRODUCTS) {
    const images = [];
    for (let i = 0; i < p.photos.length; i++) {
      const id = `${p.id}-${i + 1}`;
      const meta = await sharp(path.join(OUT_DIR, `${id}.jpg`)).metadata();
      images.push({ id, url: `/catalog/${id}.jpg`, position: i, width: meta.width ?? 1024, height: meta.height ?? 1536 });
      kinds[id] = p.photos[i].kind;
    }
    products.push({ id: p.id, name: p.name, images });
  }
  fs.writeFileSync(path.join(ROOT, "lib", "server", "catalog.json"), JSON.stringify({ products }, null, 2) + "\n");
  const fixture = {
    note: "Kind asked for in each photo's prompt by scripts/make-catalog.ts. Used by scripts/eval-picker.ts.",
    kinds,
    categories: Object.fromEntries(PRODUCTS.map((p) => [p.id, p.category])),
  };
  fs.writeFileSync(path.join(ROOT, "tests", "fixtures", "image-kinds.json"), JSON.stringify(fixture, null, 2) + "\n");
}

async function main(): Promise<void> {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  if (process.argv.includes("--index-only")) return writeIndexes();
  const openai = new OpenAI({ timeout: 300_000, maxRetries: 2 });
  const queue = [...PRODUCTS];
  const failures: string[] = [];
  const worker = async () => {
    for (let p = queue.shift(); p; p = queue.shift()) {
      try {
        await makeProduct(openai, p);
      } catch (err) {
        failures.push(`${p.id}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  if (failures.length) {
    console.error(`failed:\n${failures.join("\n")}`);
    process.exit(1);
  }
  await writeIndexes();
  console.log("catalog.json and image-kinds.json written");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
