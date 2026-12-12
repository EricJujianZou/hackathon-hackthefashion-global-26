"use client";

// The lineup sorts itself by verdict and moves each slot to its new place
// with a 600 ms FLIP (DESIGN.md build step 6). While a pointer is pressed
// inside the lineup the order holds, and the new order applies on release.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RunProduct } from "@/lib/types";
import { sortProducts } from "@/lib/client/sort";
import { Slot, type SlotProps } from "./Slot";

type SlotShared = Omit<SlotProps, "product" | "newest" | "retrying" | "retryError">;

export interface LineupProps extends SlotShared {
  products: RunProduct[];
  newestId: string | null;
  retryingId: string | null;
  retryErrors: Record<string, string>;
}

function sameOrder(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

function reducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function Lineup({ products, newestId, retryingId, retryErrors, ...shared }: LineupProps) {
  const [order, setOrder] = useState<string[]>(() => sortProducts(products).map((p) => p.productId));
  const orderRef = useRef(order);
  const nodes = useRef(new Map<string, HTMLLIElement>());
  const first = useRef<Map<string, DOMRect> | null>(null);
  const pressed = useRef(false);
  const pending = useRef<string[] | null>(null);

  const apply = (next: string[]) => {
    if (sameOrder(orderRef.current, next)) return;
    // First: record where every slot is before React commits the new order.
    const rects = new Map<string, DOMRect>();
    nodes.current.forEach((node, id) => rects.set(id, node.getBoundingClientRect()));
    first.current = rects;
    orderRef.current = next;
    setOrder(next);
  };

  useEffect(() => {
    const next = sortProducts(products).map((p) => p.productId);
    if (pressed.current) {
      pending.current = next;
      return;
    }
    apply(next);
  }, [products]);

  useEffect(() => {
    const release = () => {
      if (!pressed.current) return;
      pressed.current = false;
      if (pending.current) {
        const next = pending.current;
        pending.current = null;
        apply(next);
      }
    };
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    return () => {
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
    };
  }, []);

  useLayoutEffect(() => {
    const rects = first.current;
    first.current = null;
    if (!rects || reducedMotion()) return;

    // Last and Invert: put each moved slot back where it was, with no transition.
    const moved: HTMLLIElement[] = [];
    nodes.current.forEach((node, id) => {
      const before = rects.get(id);
      if (!before) return;
      const after = node.getBoundingClientRect();
      const dx = before.left - after.left;
      const dy = before.top - after.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      node.style.transition = "none";
      node.style.transform = `translate(${dx}px, ${dy}px)`;
      moved.push(node);
    });
    if (moved.length === 0) return;

    // Force a reflow so the inverted position is painted before the move.
    void document.body.offsetHeight;

    // Play: transition to the new place, transform only.
    for (const node of moved) {
      node.style.transition = "transform var(--dur-sort) var(--ease-sort)";
      node.style.transform = "";
      const done = () => {
        node.style.transition = "";
        node.removeEventListener("transitionend", done);
      };
      node.addEventListener("transitionend", done);
    }
  }, [order]);

  const byId = new Map(products.map((p) => [p.productId, p]));
  const ordered = order.map((id) => byId.get(id)).filter((p): p is RunProduct => !!p);
  for (const p of products) if (!order.includes(p.productId)) ordered.push(p);

  return (
    <ul
      className="lineup"
      onPointerDown={() => {
        pressed.current = true;
      }}
    >
      {ordered.map((product) => (
        <Slot
          key={product.productId}
          ref={(node) => {
            if (node) nodes.current.set(product.productId, node);
            else nodes.current.delete(product.productId);
          }}
          product={product}
          newest={product.productId === newestId}
          retrying={retryingId === product.productId}
          retryError={retryErrors[product.productId] ?? null}
          {...shared}
        />
      ))}
    </ul>
  );
}
