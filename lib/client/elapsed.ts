// Elapsed seconds for try-ons (DESIGN.md build step 4). Live seconds use the
// server clock: offset = Date.parse(run.serverTime) - Date.now() at fetch time.

"use client";

import { useEffect, useState } from "react";
import type { Attempt } from "@/lib/types";

export function clockOffset(serverTime: string, now = Date.now()): number {
  const server = Date.parse(serverTime);
  return Number.isFinite(server) ? server - now : 0;
}

/** Whole seconds since startedAt, on the server clock. Never negative. */
export function liveSeconds(startedAt: string, offset: number, now = Date.now()): number {
  const start = Date.parse(startedAt);
  if (!Number.isFinite(start)) return 0;
  return Math.max(0, Math.floor((now + offset - start) / 1000));
}

/** "21.4 s" for a finished attempt. */
export function doneSeconds(elapsedMs: number): string {
  return `${(elapsedMs / 1000).toFixed(1)} s`;
}

export function attemptSeconds(attempt: Attempt | undefined): number | null {
  if (!attempt || attempt.elapsedMs === null) return null;
  return Math.round(attempt.elapsedMs / 100) / 10;
}

/**
 * The current time, updated about once a second through requestAnimationFrame
 * while `active` is true. It stops when nothing is counting.
 */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!active) return;
    let frame = 0;
    let last = 0;
    const tick = (time: number) => {
      if (time - last >= 1000) {
        last = time;
        setNow(Date.now());
      }
      frame = requestAnimationFrame(tick);
    };
    setNow(Date.now());
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active]);

  return now;
}
