// Catalogue (`/`), demo step 1. The data loads in the browser so that the
// ?owner= token can be read and then removed from the address bar.

import { Header } from "@/components/Header";
import { CatalogueScreen } from "@/components/catalogue/CatalogueScreen";

export default function CataloguePage() {
  return (
    <div className="wrap">
      <Header />
      <CatalogueScreen />
    </div>
  );
}
