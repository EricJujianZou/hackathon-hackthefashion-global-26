"use client";

// Loads GET /api/runs/{id} and polls it every 2000 ms while the run is
// "running" and the tab is visible (DESIGN.md build step 5).

import { useCallback, useEffect, useRef, useState } from "react";
import type { Run, RunProduct } from "@/lib/types";
import { ApiFailure, FALLBACK_MESSAGE, getRun } from "./api";
import { clockOffset } from "./elapsed";

export const POLL_MS = 2000;

export interface RunState {
  run: Run | null;
  /** The message of the last failed load, or null. */
  error: string | null;
  /** Server clock minus browser clock, from the last load. */
  offset: number;
  /** Fetch the run again now; polling restarts when it is running. */
  refresh: () => Promise<Run | null>;
  /** Put one product from a retry or PATCH response into the run. */
  replaceProduct: (product: RunProduct) => void;
}

function messageOf(error: unknown): string {
  return error instanceof ApiFailure ? error.message : FALLBACK_MESSAGE;
}

export function useRun(id: string): RunState {
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const load = useCallback(async (): Promise<Run | null> => {
    try {
      const next = await getRun(id);
      if (!alive.current) return null;
      setRun(next);
      setOffset(clockOffset(next.serverTime));
      setError(null);
      return next;
    } catch (caught) {
      if (alive.current) setError(messageOf(caught));
      return null;
    }
  }, [id]);

  useEffect(() => {
    setRun(null);
    setError(null);
    void load();
  }, [load]);

  const status = run?.status;

  useEffect(() => {
    if (status !== "running") return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let paused = false;
    let stopped = false;

    const tick = async () => {
      timer = undefined;
      if (document.visibilityState !== "visible") {
        paused = true;
        return;
      }
      const next = await load();
      // A failed poll keeps the last run on screen and tries again.
      if (!stopped && (next === null || next.status === "running")) schedule();
    };

    const schedule = () => {
      if (stopped || timer !== undefined) return;
      timer = setTimeout(tick, POLL_MS);
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible" && paused) {
        paused = false;
        void tick();
      }
    };

    schedule();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopped = true;
      if (timer !== undefined) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [status, load]);

  const replaceProduct = useCallback((product: RunProduct) => {
    setRun((current) => {
      if (!current) return current;
      const working = product.stage !== "done" && product.stage !== "failed";
      return {
        ...current,
        status: working ? "running" : current.status,
        products: current.products.map((p) =>
          p.productId === product.productId ? product : p,
        ),
      };
    });
  }, []);

  return { run, error, offset, refresh: load, replaceProduct };
}
