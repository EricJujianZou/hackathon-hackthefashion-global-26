"use client";

// Run (`/runs/[id]`) and Product detail (`?p=<productId>`), DESIGN.md
// ## Screens rows 2 and 3. Product detail replaces the Run view.

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, TriangleAlert } from "lucide-react";
import type { CatalogProduct, Run, RunProduct } from "@/lib/types";
import { ApiFailure, FALLBACK_MESSAGE, exportUrl, getCatalog, retryProduct, updateProduct } from "@/lib/client/api";
import { attemptSeconds, useNow } from "@/lib/client/elapsed";
import { runDate } from "@/lib/client/format";
import { sortProducts } from "@/lib/client/sort";
import { track } from "@/lib/client/track";
import { useRun } from "@/lib/client/useRun";
import { Photo } from "@/components/Photo";
import { Lineup } from "./Lineup";
import { ProductDetail } from "./ProductDetail";

function messageOf(error: unknown): string {
  return error instanceof ApiFailure ? error.message : FALLBACK_MESSAGE;
}

function without(record: Record<string, string>, key: string): Record<string, string> {
  if (!(key in record)) return record;
  const next = { ...record };
  delete next[key];
  return next;
}

function segmentClass(product: RunProduct): string | undefined {
  if (product.stage === "done" && product.verdict) return `is-${product.verdict}`;
  if (product.stage === "failed") return "is-failed";
  return undefined;
}

/** The product whose result arrived last, while the run is still going. */
function newestResult(run: Run): string | null {
  if (run.status !== "running") return null;
  let best: { id: string; at: number } | null = null;
  for (const product of run.products) {
    const attempt = product.attempts[product.attempts.length - 1];
    if (!attempt?.resultUrl || !attempt.startedAt) continue;
    const at = Date.parse(attempt.startedAt) + (attempt.elapsedMs ?? 0);
    if (!best || at > best.at) best = { id: product.productId, at };
  }
  return best?.id ?? null;
}

/** Fires the Umami events that depend on what changed between two polls. */
function useRunEvents(run: Run | null) {
  const seen = useRef(new Map<string, { result: string | null; failed: string | null }>());
  const lastStatus = useRef<Run["status"] | null>(null);

  useEffect(() => {
    if (!run) return;
    for (const product of run.products) {
      const attempt = product.attempts[product.attempts.length - 1];
      const result = attempt?.resultUrl ? `${attempt.attempt}:${attempt.resultUrl}` : null;
      const failed = product.stage === "failed" ? `${product.attempts.length}:${product.failureMessage}` : null;
      const before = seen.current.get(product.productId);
      if (before) {
        if (result && result !== before.result) {
          track("tryon_finished", { seconds: attemptSeconds(attempt) ?? 0 });
        }
        if (failed && failed !== before.failed) track("tryon_failed");
      }
      seen.current.set(product.productId, { result, failed });
    }

    if (lastStatus.current === "running" && run.status === "done" && run.editable && !run.pinned) {
      const count = (verdict: RunProduct["verdict"]) =>
        run.products.filter((p) => p.stage === "done" && p.verdict === verdict).length;
      track("run_completed", {
        ready: count("ready"),
        fixImage: count("fix_image"),
        leaveOff: count("leave_off"),
      });
    }
    lastStatus.current = run.status;
  }, [run]);
}

/** Catalogue photos by image id, to show picked photos and thumbnails. */
function useCatalogImages() {
  const [products, setProducts] = useState<CatalogProduct[]>([]);

  useEffect(() => {
    let live = true;
    getCatalog()
      .then((catalog) => {
        if (live) setProducts(catalog.products);
      })
      .catch(() => {
        // Without the catalogue the slots fall back to each product's main photo.
      });
    return () => {
      live = false;
    };
  }, []);

  return useMemo(() => {
    const urls = new Map<string, string>();
    const byProduct = new Map<string, CatalogProduct>();
    for (const product of products) {
      byProduct.set(product.id, product);
      for (const image of product.images) urls.set(image.id, image.url);
    }
    return { imageUrl: (id: string) => urls.get(id) ?? null, byProduct };
  }, [products]);
}

export function RunScreen({ id }: { id: string }) {
  const { run, error, offset, refresh, replaceProduct } = useRun(id);
  const { imageUrl, byProduct } = useCatalogImages();
  const params = useSearchParams();
  const openId = params.get("p");

  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [retryErrors, setRetryErrors] = useState<Record<string, string>>({});
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [toggleErrors, setToggleErrors] = useState<Record<string, string>>({});

  const counting = !!run?.products.some((p) => p.stage === "trying");
  const now = useNow(counting);

  useRunEvents(run);

  const detailProduct = run && openId ? (run.products.find((p) => p.productId === openId) ?? null) : null;

  useEffect(() => {
    if (detailProduct) track("product_opened");
    // Fire once per opened product, not on every poll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailProduct?.productId]);

  const onRetry = useCallback(
    async (product: RunProduct, imageId?: string) => {
      if (!run || !product.retry) return;
      const kind = product.retry.kind;
      setRetryingId(product.productId);
      setRetryErrors((current) => without(current, product.productId));
      try {
        const { product: next } = await retryProduct(run.id, product.productId, imageId);
        track("retry_clicked", { kind });
        replaceProduct(next);
        void refresh();
      } catch (caught) {
        setRetryErrors((current) => ({ ...current, [product.productId]: messageOf(caught) }));
      } finally {
        setRetryingId(null);
      }
    },
    [run, replaceProduct, refresh],
  );

  const onToggle = useCallback(
    async (product: RunProduct) => {
      if (!run) return;
      setTogglingId(product.productId);
      setToggleErrors((current) => without(current, product.productId));
      try {
        const { product: next } = await updateProduct(run.id, product.productId, !product.enabled);
        track("product_toggled", { enabled: next.enabled });
        replaceProduct(next);
      } catch (caught) {
        setToggleErrors((current) => ({ ...current, [product.productId]: messageOf(caught) }));
      } finally {
        setTogglingId(null);
      }
    },
    [run, replaceProduct],
  );

  if (!run) {
    if (error) {
      return (
        <main className="run">
          <div className="page-error">
            <p className="alert alert-fail" role="alert">
              <TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" />
              <span>{error}</span>
            </p>
            <Link className="text-link" href="/">
              Back to the catalogue
            </Link>
          </div>
        </main>
      );
    }
    return (
      <main className="run">
        <div className="loading" role="status">
          <div className="bar is-active" aria-hidden="true" />
          <span className="visually-hidden">Loading</span>
        </div>
      </main>
    );
  }

  const sorted = sortProducts(run.products);

  if (detailProduct) {
    return (
      <main className="detail" key={detailProduct.productId}>
        <ProductDetail
          run={run}
          product={detailProduct}
          lineup={sorted}
          catalogProduct={byProduct.get(detailProduct.productId) ?? null}
          imageUrl={imageUrl}
          offset={offset}
          now={now}
          retrying={retryingId === detailProduct.productId}
          retryError={retryErrors[detailProduct.productId] ?? null}
          toggling={togglingId === detailProduct.productId}
          toggleError={toggleErrors[detailProduct.productId] ?? null}
          onRetry={onRetry}
          onToggle={onToggle}
        />
      </main>
    );
  }

  const anyDone = run.products.some((p) => p.stage === "done");

  return (
    <main className="run">
      <div className="run-head">
        <div className="run-who">
          <div className="run-thumb">
            <div className="well">
              <Photo src={run.model.url} alt="Reference model" eager />
            </div>
          </div>
          <div>
            <h1 className="run-title">{runDate(run.createdAt)}</h1>
            {run.pinned ? <p className="mono faint">Recorded run</p> : null}
          </div>
        </div>
        {anyDone ? (
          <a
            className="btn btn-accent btn-medium"
            href={exportUrl(run.id)}
            download
            onClick={() => track("export_downloaded")}
          >
            <Download size={20} strokeWidth={1.75} aria-hidden="true" />
            <span className="btn-label">Download CSV</span>
          </a>
        ) : null}
      </div>

      <div className="segments" aria-hidden="true">
        {sorted.map((product) => (
          <span key={product.productId} className={segmentClass(product)} />
        ))}
      </div>

      {error ? (
        <p className="alert alert-fail run-error" role="alert">
          <TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : null}

      <Lineup
        runId={run.id}
        products={run.products}
        modelUrl={run.model.url}
        imageUrl={imageUrl}
        offset={offset}
        now={now}
        editable={run.editable}
        newestId={newestResult(run)}
        retryingId={retryingId}
        retryErrors={retryErrors}
        onRetry={(product) => void onRetry(product)}
      />
    </main>
  );
}
