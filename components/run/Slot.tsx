"use client";

// One lineup slot in any of the seven stages (DESIGN.md ## Design brief
// <structure> "State sequence per slot"). The well and the three text lines
// keep a fixed size, so a stage change never moves the layout.

import Link from "next/link";
import { forwardRef } from "react";
import { RotateCw, TriangleAlert } from "lucide-react";
import type { Attempt, RunProduct } from "@/lib/types";
import { doneSeconds, liveSeconds } from "@/lib/client/elapsed";
import { STAGE_WORD, resultAlt, showsBar, slotFailureLine } from "@/lib/client/labels";
import { Photo } from "@/components/Photo";
import { VerdictStatus } from "./Verdict";

export type ImageUrl = (imageId: string) => string | null;

export interface SlotProps {
  runId: string;
  product: RunProduct;
  modelUrl: string;
  imageUrl: ImageUrl;
  offset: number;
  now: number;
  newest?: boolean;
  editable: boolean;
  retrying?: boolean;
  retryError?: string | null;
  onRetry?: (product: RunProduct) => void;
}

function lastAttempt(product: RunProduct): Attempt | undefined {
  return product.attempts[product.attempts.length - 1];
}

/** The garment photo sent for the current attempt, or the picked one. */
export function garmentUrl(product: RunProduct, imageUrl: ImageUrl): string {
  const attempt = lastAttempt(product);
  const id = attempt?.imageId ?? product.pick?.imageId;
  return (id ? imageUrl(id) : null) ?? product.mainImageUrl;
}

function SlotImage({ product, modelUrl, imageUrl }: Pick<SlotProps, "product" | "modelUrl" | "imageUrl">) {
  const attempt = lastAttempt(product);
  const result = attempt?.resultUrl ?? null;

  switch (product.stage) {
    case "queued":
      return <Photo src={product.mainImageUrl} alt="" className="is-faint" />;
    case "picking":
      return <Photo src={product.mainImageUrl} alt="" />;
    case "waiting":
      return <Photo src={garmentUrl(product, imageUrl)} alt="" />;
    case "trying":
      return <Photo src={modelUrl} alt="" className="is-reference" />;
    case "checking":
    case "done":
    case "failed":
      if (result) return <Photo key={result} src={result} alt={resultAlt(product.name)} fade />;
      return <Photo src={garmentUrl(product, imageUrl)} alt="" className="is-faint" />;
  }
}

function aiMadeLine(attempt: Attempt | undefined): string | null {
  if (!attempt?.resultUrl || attempt.elapsedMs === null) return null;
  return `AI-made · ${doneSeconds(attempt.elapsedMs)}`;
}

function SlotLines({ product, offset, now, retryError }: Pick<SlotProps, "product" | "offset" | "now" | "retryError">) {
  const attempt = lastAttempt(product);

  if (retryError) {
    return (
      <span className="slot-failure" role="alert">
        <TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" />
        <span className="slot-error">{retryError}</span>
      </span>
    );
  }

  if (product.stage === "failed") {
    // The slot shows a two-line version; screen readers and Product detail get the full message.
    const full = product.failureMessage ?? STAGE_WORD.failed;
    const short = slotFailureLine(product);
    return (
      <span className="slot-failure">
        <TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" />
        {short === full ? (
          <span>{full}</span>
        ) : (
          <span>
            <span aria-hidden="true">{short}</span>
            <span className="visually-hidden">{full}</span>
          </span>
        )}
      </span>
    );
  }

  if (product.stage === "waiting" && product.pick) {
    return <span className="slot-span mono soft">{product.pick.tryonTitle}</span>;
  }

  if (product.stage === "done" && product.verdict) {
    const line = aiMadeLine(attempt);
    return (
      <>
        <VerdictStatus verdict={product.verdict} />
        {line ? <span className="mono faint">{line}</span> : null}
      </>
    );
  }

  let third: string | null = null;
  if (product.stage === "trying" && attempt?.startedAt) {
    third = `${liveSeconds(attempt.startedAt, offset, now)} s`;
  } else if (product.stage === "checking") {
    third = aiMadeLine(attempt);
  }

  return (
    <>
      <span className="status soft">
        <span className="status-word">{STAGE_WORD[product.stage]}</span>
      </span>
      {third ? <span className="mono faint">{third}</span> : null}
    </>
  );
}

export const Slot = forwardRef<HTMLLIElement, SlotProps>(function Slot(
  { runId, product, modelUrl, imageUrl, offset, now, newest, editable, retrying, retryError, onRetry },
  ref,
) {
  const canRetry = editable && product.stage === "failed" && product.retry !== null && onRetry;

  return (
    <li
      ref={ref}
      className={newest ? "slot is-newest" : "slot"}
      data-product={product.productId}
      data-stage={product.stage}
      data-verdict={product.verdict ?? undefined}
      data-picked={product.pick?.imageId}
    >
      <Link
        className="slot-link"
        href={`/runs/${encodeURIComponent(runId)}?p=${encodeURIComponent(product.productId)}`}
      >
        <div className="well">
          <SlotImage product={product} modelUrl={modelUrl} imageUrl={imageUrl} />
          {showsBar(product.stage) ? <div className="bar is-active" aria-hidden="true" /> : null}
        </div>
        <div className="slot-meta">
          <span className="slot-name">{product.name}</span>
          <SlotLines product={product} offset={offset} now={now} retryError={retryError} />
        </div>
      </Link>
      {canRetry ? (
        <button
          type="button"
          className="btn btn-ink btn-small slot-retry"
          aria-busy={retrying || undefined}
          disabled={retrying}
          onClick={() => onRetry(product)}
        >
          <RotateCw size={16} strokeWidth={1.75} aria-hidden="true" />
          <span className="btn-label">Try again</span>
          {product.retry?.costsCredit ? <span className="mono">1 credit</span> : null}
        </button>
      ) : null}
    </li>
  );
});
