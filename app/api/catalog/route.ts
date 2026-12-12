import type { CatalogResponse } from "@/lib/types";
import { getAllowance } from "@/lib/server/allowance";
import { catalogProducts } from "@/lib/server/catalog";
import { handle, json } from "@/lib/server/http";
import { houseModel, modelPhoto, pinnedRunId } from "@/lib/server/runs";
import { ownerTokenMatches } from "@/lib/server/visitor";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// GET /api/catalog: the catalogue, the house model, this visitor's live allowance and the
// pinned run id. Sets pf_visitor; with ?owner=<OWNER_TOKEN> (timing-safe match) sets pf_owner.
export async function GET(req: Request) {
  return handle(req, async (visitor) => {
    const ownerParam = new URL(req.url).searchParams.get("owner");
    const setOwner = !!ownerParam && ownerTokenMatches(ownerParam);
    if (setOwner) visitor.owner = true;
    const house = houseModel();
    const body: CatalogResponse = {
      products: catalogProducts(),
      houseModel: house ? modelPhoto(house) : null,
      live: await getAllowance(visitor),
      pinnedRunId: pinnedRunId(),
    };
    return { res: json(body), setOwner };
  });
}
