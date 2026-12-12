// Catalogue (`/`), demo step 1. The products, the house model and the pinned run id are
// rendered on the server, so the grid is in the first paint and nothing below it moves when
// the data arrives (DESIGN.md checklist 18, CLS under 0.02). The visitor's live allowance
// still loads in the browser through GET /api/catalog, which also reads the ?owner= token
// and then removes it from the address bar.

import { Header } from "@/components/Header";
import { CatalogueScreen, type CatalogBase } from "@/components/catalogue/CatalogueScreen";
import { boot } from "@/lib/server/boot";
import { catalogProducts } from "@/lib/server/catalog";
import { houseModel, modelPhoto, pinnedRunId } from "@/lib/server/runs";

export const dynamic = "force-dynamic";

/** The same values GET /api/catalog returns, without the visitor's allowance. */
async function catalogBase(): Promise<CatalogBase | null> {
  try {
    await boot();
    const house = houseModel();
    return {
      products: catalogProducts(),
      houseModel: house ? modelPhoto(house) : null,
      pinnedRunId: pinnedRunId(),
    };
  } catch (err) {
    // The browser fetch shows its own loading and error states when this is missing.
    console.error("[catalogue] server render without data:", err instanceof Error ? err.message : err);
    return null;
  }
}

export default async function CataloguePage() {
  const initial = await catalogBase();
  return (
    <div className="wrap">
      <Header />
      <CatalogueScreen initial={initial} />
    </div>
  );
}
