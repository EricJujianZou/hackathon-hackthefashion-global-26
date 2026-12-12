import "server-only";
import type { CatalogProduct, ImageKind, ImagePick } from "@/lib/types";
import type { PickOutput } from "./openai";
import { clip } from "./verdict";

// Turns the model's photo labels into an ImagePick (ARCH.md, POST /api/runs, step 1).
// Usable photos show a single garment, the whole garment, and are not close_up or lifestyle.
// The order is fixed here, not left to the model: on_model and ghost_mannequin on a plain
// background, then hanger, then on_model and ghost_mannequin on a busy background, then
// flat_lay. Inside a tier the model's rankedIndexes order wins, then the store's position.

/** ImagePick plus the kind of every photo; `kinds` is stored but never sent to the browser. */
export interface StoredPick extends ImagePick {
  kinds: Record<string, ImageKind>;
}

function tier(kind: ImageKind, plain: boolean): number {
  if ((kind === "on_model" || kind === "ghost_mannequin") && plain) return 0;
  if (kind === "hanger") return 1;
  if (kind === "on_model" || kind === "ghost_mannequin") return 2;
  if (kind === "flat_lay") return 3;
  return 9;
}

export function buildPick(product: CatalogProduct, out: PickOutput): StoredPick | null {
  const kinds: Record<string, ImageKind> = {};
  const labels = product.images.map((image, index) => {
    const label = out.photos.find((p) => p.index === index);
    const kind: ImageKind = label?.kind ?? "lifestyle";
    kinds[image.id] = kind;
    const usable = !!label && label.singleGarment && label.wholeGarmentVisible && kind !== "close_up" && kind !== "lifestyle";
    const modelRank = out.rankedIndexes.indexOf(index);
    return { image, index, kind, usable, tier: tier(kind, !!label?.plainBackground), modelRank: modelRank < 0 ? 99 : modelRank };
  });
  const ranked = labels
    .filter((l) => l.usable)
    .sort((a, b) => a.tier - b.tier || a.modelRank - b.modelRank || a.image.position - b.image.position);
  if (ranked.length === 0) return null;
  const main = product.images[0];
  const picked = ranked[0];
  const title = clip(out.tryonTitle, 120) || product.name;
  return {
    imageId: picked.image.id,
    mainKind: kinds[main.id],
    pickedKind: picked.kind,
    replacedMain: picked.image.id !== main.id,
    category: out.category,
    tryonTitle: title,
    rankedImageIds: ranked.map((l) => l.image.id),
    kinds,
  };
}

export function publicPick(stored: StoredPick | null): ImagePick | null {
  if (!stored) return null;
  return {
    imageId: stored.imageId,
    mainKind: stored.mainKind,
    pickedKind: stored.pickedKind,
    replacedMain: stored.replacedMain,
    category: stored.category,
    tryonTitle: stored.tryonTitle,
    rankedImageIds: stored.rankedImageIds,
  };
}
