"use client";

// A plain <img> inside a photo well. Never next/image: it would re-encode the
// try-on result and drop the AI label metadata (DESIGN.md build step 7).
// A photo that fails to load turns invisible, so the well shows no broken image.

import { useCallback, useState } from "react";

type Status = "loading" | "loaded" | "gone";

export interface PhotoProps {
  src: string;
  alt: string;
  width?: number;
  height?: number;
  /** Extra classes from globals.css: is-faint, is-reference. */
  className?: string;
  /** Fade in over 250 ms once loaded (try-on results). */
  fade?: boolean;
  eager?: boolean;
}

export function Photo({
  src,
  alt,
  width = 600,
  height = 800,
  className,
  fade = false,
  eager = false,
}: PhotoProps) {
  const [state, setState] = useState<{ src: string; status: Status }>({ src, status: "loading" });
  const status: Status = state.src === src ? state.status : "loading";

  const ref = useCallback(
    (img: HTMLImageElement | null) => {
      if (img && img.complete && img.currentSrc) {
        setState({ src, status: img.naturalWidth > 0 ? "loaded" : "gone" });
      }
    },
    [src],
  );

  const classes = [
    className,
    fade ? "is-result" : null,
    fade && status === "loaded" ? "is-loaded" : null,
    status === "gone" ? "is-gone" : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={ref}
      src={src}
      alt={alt}
      width={width}
      height={height}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      className={classes || undefined}
      onLoad={() => setState({ src, status: "loaded" })}
      onError={() => setState({ src, status: "gone" })}
    />
  );
}
