// Run (`/runs/[id]`) and Product detail (`/runs/[id]?p=<productId>`),
// demo steps 2 to 5. The run loads and polls in the browser.

import { Suspense } from "react";
import { Header } from "@/components/Header";
import { RunScreen } from "@/components/run/RunScreen";

export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="wrap">
      <Header />
      <Suspense fallback={null}>
        <RunScreen id={id} />
      </Suspense>
    </div>
  );
}
