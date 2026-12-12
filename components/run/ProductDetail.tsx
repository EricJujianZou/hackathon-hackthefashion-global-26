"use client";

// Product detail (`/runs/[id]?p=<productId>`), demo steps 4 and 5: the garment
// photo next to the result, the six attribute checks, earlier attempts, and
// the retry and switch-on actions. DESIGN.md ## Screens, row 3.

import Link from "next/link";
import { Fragment, useState } from "react";
import { ArrowLeft, RotateCw, TriangleAlert } from "lucide-react";
import type { Attempt, CatalogProduct, Run, RunProduct } from "@/lib/types";
import { liveSeconds } from "@/lib/client/elapsed";
import {
  ATTRIBUTE_ORDER,
  ATTRIBUTE_WORD,
  IMAGE_KIND_WORD,
  STAGE_WORD,
  resultAlt,
  retryLabel,
  showsBar,
} from "@/lib/client/labels";
import { Photo } from "@/components/Photo";
import { garmentUrl, type ImageUrl } from "./Slot";
import { ATTRIBUTE_STATUS_WORD, AttributeIcon, VerdictStatus } from "./Verdict";

export interface ProductDetailProps {
  run: Run;
  product: RunProduct;
  lineup: RunProduct[];
  catalogProduct: CatalogProduct | null;
  imageUrl: ImageUrl;
  offset: number;
  now: number;
  retrying: boolean;
  retryError: string | null;
  toggling: boolean;
  toggleError: string | null;
  onRetry: (product: RunProduct) => void;
  onToggle: (product: RunProduct) => void;
}

const AI_LINE = "AI-made try-on preview. Fit, colour and drape may differ from the real garment.";

function lastAttempt(product: RunProduct): Attempt | undefined {
  return product.attempts[product.attempts.length - 1];
}

function lastChecked(product: RunProduct): Attempt | undefined {
  for (let i = product.attempts.length - 1; i >= 0; i--) {
    if (product.attempts[i].attributes.length > 0) return product.attempts[i];
  }
  return undefined;
}

function Alert({ children }: { children: React.ReactNode }) {
  return (
    <p className="alert alert-fail" role="alert">
      <TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

function Strip({ run, lineup, current }: { run: Run; lineup: RunProduct[]; current: string }) {
  return (
    <ul className="strip">
      {lineup.map((p) => {
        const result = lastAttempt(p)?.resultUrl ?? null;
        return (
          <li key={p.productId}>
            <Link
              href={`/runs/${encodeURIComponent(run.id)}?p=${encodeURIComponent(p.productId)}`}
              aria-current={p.productId === current ? "page" : undefined}
              aria-label={p.name}
              scroll={false}
            >
              <div className="well">
                <Photo src={result ?? p.mainImageUrl} alt="" />
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function GarmentColumn({
  product,
  catalogProduct,
  imageUrl,
}: Pick<ProductDetailProps, "product" | "catalogProduct" | "imageUrl">) {
  const images = catalogProduct?.images ?? [];
  const currentId = lastAttempt(product)?.imageId ?? product.pick?.imageId ?? null;
  // A thumb choice holds only for the attempt it was made on: after a retry with the next
  // photo, the big photo follows the photo the new try-on used.
  const [choice, setChoice] = useState<{ base: string | null; id: string | null }>({ base: currentId, id: currentId });
  const shownId = choice.base === currentId ? choice.id : currentId;
  const setShownId = (id: string) => setChoice({ base: currentId, id });
  const shown = images.find((image) => image.id === shownId);
  const src = shown?.url ?? garmentUrl(product, imageUrl);
  const pickedId = product.pick?.imageId ?? null;

  const altFor = (imageId: string | null, index: number) =>
    imageId !== null && imageId === pickedId && product.pick
      ? `${product.name}, ${IMAGE_KIND_WORD[product.pick.pickedKind]}`
      : `${product.name}, photo ${index + 1}`;

  const shownIndex = Math.max(0, images.findIndex((image) => image.id === (shown?.id ?? currentId)));

  return (
    <div className="detail-col garment-col">
      <div className="well">
        <Photo key={src} src={src} alt={altFor(shown?.id ?? currentId, shownIndex)} eager />
      </div>
      {images.length > 1 ? (
        <ul className="thumbs">
          {images.map((image, index) => {
            // The accessible name starts with the words the button shows (WCAG 2.5.3, axe
            // label-content-name-mismatch), so a voice command that says "Picked" finds it.
            const marks = [image.position === 0 ? "Main" : null, image.id === pickedId ? "Picked" : null].filter(
              (word): word is string => word !== null,
            );
            return (
              <li key={image.id}>
                <button
                  type="button"
                  className="thumb-btn"
                  aria-pressed={image.id === (shown?.id ?? currentId)}
                  aria-label={[...marks, altFor(image.id, index)].join(", ")}
                  onClick={() => setShownId(image.id)}
                >
                  <div className="well">
                    <Photo src={image.url} alt="" width={image.width} height={image.height} />
                  </div>
                  {marks.map((word, i) => (
                    // The space between the words keeps "Main Picked" two words in the text
                    // the name is compared with; a grid does not render a lone space.
                    <Fragment key={word}>
                      {i > 0 ? " " : null}
                      <span className="mono">{word}</span>
                    </Fragment>
                  ))}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

function ResultColumn({ run, product }: Pick<ProductDetailProps, "run" | "product">) {
  const result = lastAttempt(product)?.resultUrl ?? null;
  return (
    <div className="detail-col result-col">
      <div className="well">
        {result ? (
          <Photo key={result} src={result} alt={resultAlt(product.name)} fade eager />
        ) : (
          <Photo src={run.model.url} alt="" className="is-reference" eager />
        )}
        {showsBar(product.stage) ? <div className="bar is-active" aria-hidden="true" /> : null}
      </div>
      {result ? <p className="mono faint">{AI_LINE}</p> : null}
    </div>
  );
}

function StateLine({ product, offset, now }: Pick<ProductDetailProps, "product" | "offset" | "now">) {
  if (product.stage === "done" && product.verdict) {
    return (
      <div className="verdict-line">
        <VerdictStatus verdict={product.verdict} size={20} />
        {product.reason ? <p className="reason-text soft">{product.reason}</p> : null}
      </div>
    );
  }
  if (product.stage === "failed") {
    return <Alert>{product.failureMessage ?? STAGE_WORD.failed}</Alert>;
  }
  const attempt = lastAttempt(product);
  const seconds =
    product.stage === "trying" && attempt?.startedAt
      ? `${liveSeconds(attempt.startedAt, offset, now)} s`
      : null;
  return (
    <p className="stage-line soft">
      <span>{STAGE_WORD[product.stage]}</span>
      {seconds ? <span className="mono">{seconds}</span> : null}
    </p>
  );
}

function Attributes({ product }: { product: RunProduct }) {
  const checked = lastChecked(product);
  if (!checked) return null;
  const rows = [...checked.attributes].sort(
    (a, b) => ATTRIBUTE_ORDER.indexOf(a.name) - ATTRIBUTE_ORDER.indexOf(b.name),
  );
  return (
    <ul className="attrs">
      {rows.map((row) => (
        <li
          key={row.name}
          className={row.status === "mismatch" ? "attr is-mismatch" : "attr"}
          data-status={row.status}
        >
          <AttributeIcon status={row.status} />
          <span className="attr-name">
            {ATTRIBUTE_WORD[row.name]}
            <span className="visually-hidden">, {ATTRIBUTE_STATUS_WORD[row.status]}</span>
          </span>
          <span className="soft">{row.note}</span>
        </li>
      ))}
    </ul>
  );
}

function EarlierAttempts({ product, imageUrl }: { product: RunProduct; imageUrl: ImageUrl }) {
  if (product.attempts.length < 2) return null;
  const earlier = product.attempts.slice(0, -1);
  return (
    <ul className="attempts" aria-label="Earlier attempts">
      {earlier.map((attempt) => (
        <li key={attempt.attempt} className="attempt">
          <div className="well">
            {attempt.resultUrl ? (
              <Photo src={attempt.resultUrl} alt={resultAlt(product.name)} fade />
            ) : (
              <Photo
                src={imageUrl(attempt.imageId) ?? product.mainImageUrl}
                alt=""
                className="is-faint"
              />
            )}
          </div>
          {attempt.verdict ? (
            <VerdictStatus verdict={attempt.verdict} hideWord />
          ) : attempt.status === "failed" ? (
            <span className="status faint">
              <TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" />
              <span className="visually-hidden">{STAGE_WORD.failed}</span>
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function Actions({
  run,
  product,
  retrying,
  retryError,
  toggling,
  toggleError,
  onRetry,
  onToggle,
}: Pick<
  ProductDetailProps,
  "run" | "product" | "retrying" | "retryError" | "toggling" | "toggleError" | "onRetry" | "onToggle"
>) {
  if (!run.editable) return null;
  const canToggle = product.stage === "done";
  if (!product.retry && !canToggle && !retryError && !toggleError) return null;

  return (
    <div className="actions">
      {product.retry || retryError ? (
        // Under 1024px this block is a bar fixed to the bottom, like Run check on the Catalogue,
        // so the one main action of the view is on the first screen.
        <div className="retry-action">
          {product.retry ? (
            <div className="action-row">
              <button
                type="button"
                className="btn btn-accent"
                aria-busy={retrying || undefined}
                disabled={retrying}
                onClick={() => onRetry(product)}
              >
                <RotateCw size={20} strokeWidth={1.75} aria-hidden="true" />
                <span className="btn-label">{retryLabel(product)}</span>
              </button>
              {product.retry.costsCredit ? <span className="mono soft">1 credit</span> : null}
            </div>
          ) : null}
          {retrying ? <div className="bar is-active" aria-hidden="true" /> : null}
          {retryError ? <Alert>{retryError}</Alert> : null}
        </div>
      ) : null}
      {canToggle ? (
        <button
          type="button"
          role="switch"
          className="switch"
          aria-checked={product.enabled}
          aria-busy={toggling || undefined}
          disabled={toggling}
          onClick={() => onToggle(product)}
        >
          <span className="switch-track" aria-hidden="true">
            <span className="switch-thumb" />
          </span>
          <span className="switch-label">Switch on</span>
        </button>
      ) : null}
      {toggleError ? <Alert>{toggleError}</Alert> : null}
    </div>
  );
}

export function ProductDetail(props: ProductDetailProps) {
  const { run, product, lineup } = props;

  return (
    <>
      <div className="detail-nav">
        <Link className="icon-btn" href={`/runs/${encodeURIComponent(run.id)}`} aria-label="Back to the lineup">
          <ArrowLeft size={20} strokeWidth={1.75} aria-hidden="true" />
        </Link>
        <Strip run={run} lineup={lineup} current={product.productId} />
      </div>

      <div
        className="detail-cols"
        data-product={product.productId}
        data-stage={product.stage}
        data-verdict={product.verdict ?? undefined}
      >
        <GarmentColumn product={product} catalogProduct={props.catalogProduct} imageUrl={props.imageUrl} />
        <ResultColumn run={run} product={product} />
        <div className="facts">
          <h1 className="product-name">{product.name}</h1>
          {product.pick ? <p className="mono soft">{product.pick.tryonTitle}</p> : null}
          <StateLine product={product} offset={props.offset} now={props.now} />
          <Attributes product={product} />
          <EarlierAttempts product={product} imageUrl={props.imageUrl} />
          <Actions
            run={run}
            product={product}
            retrying={props.retrying}
            retryError={props.retryError}
            toggling={props.toggling}
            toggleError={props.toggleError}
            onRetry={props.onRetry}
            onToggle={props.onToggle}
          />
        </div>
      </div>
    </>
  );
}
