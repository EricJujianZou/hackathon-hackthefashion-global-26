import "server-only";
import path from "node:path";
import type { CatalogImage, CatalogProduct } from "@/lib/types";
import { config } from "./config";
import catalogJson from "./catalog.json";

// The catalogue lives in lib/server/catalog.json (written by scripts/make-catalog.ts),
// with the photos in public/catalog/. Photo kinds are not stored here; the pick finds them.

const products: CatalogProduct[] = (catalogJson as { products: CatalogProduct[] }).products.map((p) => ({
  ...p,
  images: [...p.images].sort((a, b) => a.position - b.position),
}));

const byId = new Map(products.map((p) => [p.id, p]));
const imageIndex = new Map<string, { product: CatalogProduct; image: CatalogImage }>();
for (const product of products) for (const image of product.images) imageIndex.set(image.id, { product, image });

export function catalogProducts(): CatalogProduct[] {
  return products;
}

export function findProduct(id: string): CatalogProduct | undefined {
  return byId.get(id);
}

export function findImage(imageId: string): { product: CatalogProduct; image: CatalogImage } | undefined {
  return imageIndex.get(imageId);
}

export function imageFilePath(image: CatalogImage): string {
  return path.join(config.publicDir(), image.url.replace(/^\/+/, ""));
}
