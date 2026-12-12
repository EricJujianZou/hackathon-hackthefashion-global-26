"use client";

// Catalogue (`/`), demo step 1: choose the reference model and the products,
// then start a check. DESIGN.md ## Screens, row 1.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Plus, RotateCw, TriangleAlert } from "lucide-react";
import type { CatalogProduct, CatalogResponse, LiveBlockReason, ModelPhoto } from "@/lib/types";
import { ApiFailure, FALLBACK_MESSAGE, createModel, createRun, getCatalog } from "@/lib/client/api";
import { track } from "@/lib/client/track";
import { Photo } from "@/components/Photo";

const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

export const REASON_LINE: Record<LiveBlockReason, string> = {
  no_key: "Live try-ons are paused.",
  credits_low: "Live try-ons are paused.",
  daily_limit: "Live try-ons are full for today.",
  visitor_limit: "You used your try-ons for today.",
};

function messageOf(error: unknown): string {
  return error instanceof ApiFailure ? error.message : FALLBACK_MESSAGE;
}

/** Reads ?owner=, then removes it from the address bar (DESIGN.md gotchas). */
function takeOwnerToken(): string | null {
  const url = new URL(window.location.href);
  const owner = url.searchParams.get("owner");
  if (owner === null) return null;
  url.searchParams.delete("owner");
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  return owner;
}

function Alert({ children }: { children: React.ReactNode }) {
  return (
    <p className="alert alert-fail" role="alert">
      <TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <>
      <Alert>{message}</Alert>
      <button type="button" className="text-link" onClick={onRetry}>
        <RotateCw size={16} strokeWidth={1.75} aria-hidden="true" />
        Try again
      </button>
    </>
  );
}

function ProductTile({
  product,
  included,
  onToggle,
}: {
  product: CatalogProduct;
  included: boolean;
  onToggle: () => void;
}) {
  const main = product.images[0];
  return (
    <li>
      <button
        type="button"
        className={included ? "tile" : "tile is-excluded"}
        aria-pressed={included}
        data-product={product.id}
        onClick={onToggle}
      >
        <div className="well well-tile">
          {main ? <Photo src={main.url} alt="" width={main.width} height={main.height} /> : null}
          <span className="plus" aria-hidden="true">
            {included ? <Check size={16} strokeWidth={1.75} /> : <Plus size={16} strokeWidth={1.75} />}
          </span>
        </div>
        <span className="tile-name">{product.name}</span>
      </button>
    </li>
  );
}

function ModelPanel({
  model,
  onUploaded,
  consentOpen,
  setConsentOpen,
  consentRef,
}: {
  model: ModelPhoto | null;
  onUploaded: (model: ModelPhoto) => void;
  consentOpen: boolean;
  setConsentOpen: (open: boolean) => void;
  consentRef: React.RefObject<HTMLInputElement | null>;
}) {
  const [consented, setConsented] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setError(null);
    if (file.size > MAX_PHOTO_BYTES) {
      setError("Use a photo under 10 MB.");
      input.value = "";
      return;
    }
    setUploading(true);
    try {
      const { model: created } = await createModel(file);
      track("model_uploaded");
      onUploaded(created);
      setConsentOpen(false);
      setConsented(false);
    } catch (caught) {
      if (caught instanceof ApiFailure && caught.code === "photo_rejected") track("photo_rejected");
      setError(messageOf(caught));
    } finally {
      setUploading(false);
      input.value = "";
    }
  };

  const locked = !consented || uploading;

  return (
    <section className={model ? "model" : "model no-photo"} aria-label="Reference model">
      {model ? (
        <div className="model-photo">
          <div className="well">
            <Photo src={model.url} alt="Reference model" eager />
          </div>
        </div>
      ) : null}
      <div className="model-side">
        {consentOpen ? (
          <div className="consent">
            <label className="consent-check">
              <input
                ref={consentRef}
                type="checkbox"
                checked={consented}
                disabled={uploading}
                onChange={(event) => setConsented(event.currentTarget.checked)}
              />
              <span>I am the adult in this photo and agree to try-ons.</span>
            </label>
            <label className={locked ? "file-row is-disabled" : "file-row"}>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={locked}
                onChange={onFile}
              />
              <span>Choose photo</span>
            </label>
            {uploading ? (
              <div className="checking" role="status">
                <div className="bar is-active" aria-hidden="true" />
                <span className="soft">Checking photo</span>
              </div>
            ) : null}
            {error ? <Alert>{error}</Alert> : null}
          </div>
        ) : (
          <button type="button" className="btn btn-ink btn-medium" onClick={() => setConsentOpen(true)}>
            <span className="btn-label">Use my photo</span>
          </button>
        )}
      </div>
    </section>
  );
}

/** The part of GET /api/catalog that is the same for every visitor; the page renders it on the server. */
export type CatalogBase = Pick<CatalogResponse, "products" | "houseModel" | "pinnedRunId">;

function LoadingLine({ className }: { className: string }) {
  return (
    <div className={className} role="status">
      <div className="bar is-active" aria-hidden="true" />
      <span className="visually-hidden">Loading</span>
    </div>
  );
}

export function CatalogueScreen({ initial = null }: { initial?: CatalogBase | null }) {
  const router = useRouter();
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [visitorModel, setVisitorModel] = useState<ModelPhoto | null>(null);
  const [excluded, setExcluded] = useState<Set<string>>(() => new Set());
  const [consentOpen, setConsentOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const consentRef = useRef<HTMLInputElement | null>(null);
  const owner = useRef<string | null | undefined>(undefined);

  const load = useCallback(async () => {
    if (owner.current === undefined) owner.current = takeOwnerToken();
    setLoadError(null);
    try {
      setCatalog(await getCatalog(owner.current));
    } catch (caught) {
      setLoadError(messageOf(caught));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (consentOpen) consentRef.current?.focus();
  }, [consentOpen]);

  const base: CatalogBase | null = catalog ?? initial;
  const model = visitorModel ?? base?.houseModel ?? null;
  const included = base ? base.products.filter((p) => !excluded.has(p.id)).map((p) => p.id) : [];

  const toggle = (id: string) => {
    setRunError(null);
    setExcluded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const runCheck = async () => {
    if (!model) {
      setConsentOpen(true);
      consentRef.current?.focus();
      return;
    }
    setRunError(null);
    setCreating(true);
    try {
      const { runId } = await createRun(model.id, included);
      track("run_check_clicked", { products: included.length });
      router.push(`/runs/${encodeURIComponent(runId)}`);
    } catch (caught) {
      setRunError(messageOf(caught));
      setCreating(false);
    }
  };

  let action: React.ReactNode = null;
  if (catalog) {
    const { live, pinnedRunId } = catalog;
    if (live.allowed) {
      action = (
        <>
          <button
            type="button"
            className="btn btn-accent"
            disabled={included.length === 0}
            aria-busy={creating || undefined}
            onClick={() => {
              if (!creating) void runCheck();
            }}
          >
            <span className="btn-label">Run check</span>
          </button>
          {creating ? <div className="bar is-active run-bar" aria-hidden="true" /> : null}
          {runError ? <Alert>{runError}</Alert> : null}
        </>
      );
    } else {
      const reason = live.reason ? REASON_LINE[live.reason] : REASON_LINE.no_key;
      action = (
        <>
          {pinnedRunId ? (
            <Link
              className="btn btn-accent"
              href={`/runs/${encodeURIComponent(pinnedRunId)}`}
              onClick={() => track("recorded_run_opened")}
            >
              <span className="btn-label">Open recorded run</span>
            </Link>
          ) : null}
          <p className="reason soft">{reason}</p>
        </>
      );
    }
  } else if (base && loadError) {
    action = <LoadError message={loadError} onRetry={() => void load()} />;
  } else if (base) {
    // The grid is already on screen; only the visitor's allowance is still loading. The
    // placeholder has the button's height, so the button takes its place without a jump.
    action = <LoadingLine className="action-wait" />;
  }

  return (
    <main className="catalogue">
      <div className="cat-head">
        <div>
          <h1 className="title">Check every try-on before your shoppers see it</h1>
          <p className="lede soft">
            Preflight picks the best photo of each product, tries it on with Clothsy AI, and flags
            results that change the garment.
          </p>
        </div>
        {action ? <div className="run-action">{action}</div> : null}
      </div>

      {base ? (
        <div className="cat-body">
          <ModelPanel
            model={model}
            onUploaded={setVisitorModel}
            consentOpen={consentOpen}
            setConsentOpen={setConsentOpen}
            consentRef={consentRef}
          />
          <ul className="products">
            {base.products.map((product) => (
              <ProductTile
                key={product.id}
                product={product}
                included={!excluded.has(product.id)}
                onToggle={() => toggle(product.id)}
              />
            ))}
          </ul>
        </div>
      ) : loadError ? (
        <div className="page-error">
          <LoadError message={loadError} onRetry={() => void load()} />
        </div>
      ) : (
        <LoadingLine className="loading" />
      )}

      <p className="cat-foot soft">Product photos are AI-generated for this demo.</p>
    </main>
  );
}
