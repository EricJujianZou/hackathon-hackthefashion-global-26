// Umami custom events from ARCH.md ## Analytics. The script tag sits in
// app/layout.tsx; when it is blocked or not loaded yet, events are dropped.

type EventData = Record<string, string | number | boolean>;

declare global {
  interface Window {
    umami?: { track: (event: string, data?: EventData) => void };
  }
}

export type TrackEvent =
  | "model_uploaded"
  | "photo_rejected"
  | "run_check_clicked"
  | "recorded_run_opened"
  | "tryon_finished"
  | "tryon_failed"
  | "run_completed"
  | "product_opened"
  | "retry_clicked"
  | "product_toggled"
  | "export_downloaded";

export function track(event: TrackEvent, data?: EventData): void {
  if (typeof window === "undefined") return;
  try {
    window.umami?.track(event, data);
  } catch {
    // Analytics must never break the page.
  }
}
