// Lineup order from DESIGN.md build step 6: Ready, Fix image, Leave off,
// failed, then products still working in request order.

import type { RunProduct } from "@/lib/types";

function rank(product: RunProduct): number {
  if (product.stage === "done") {
    if (product.verdict === "ready") return 0;
    if (product.verdict === "fix_image") return 1;
    if (product.verdict === "leave_off") return 2;
    return 3;
  }
  if (product.stage === "failed") return 3;
  return 4;
}

export function sortProducts(products: RunProduct[]): RunProduct[] {
  return products
    .map((product, index) => ({ product, index }))
    .sort((a, b) => rank(a.product) - rank(b.product) || a.index - b.index)
    .map(({ product }) => product);
}
