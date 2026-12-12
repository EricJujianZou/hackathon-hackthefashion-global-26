// Words shown for verdicts, stages and attributes (DESIGN.md ## Screens and ## Gotchas).

import type { AttributeName, ProductStage, RunProduct, Verdict } from "@/lib/types";

export const VERDICT_WORD: Record<Verdict, string> = {
  ready: "Ready",
  fix_image: "Fix image",
  leave_off: "Leave off",
};

export const STAGE_WORD: Record<ProductStage, string> = {
  queued: "Queued",
  picking: "Picking photo",
  waiting: "Waiting",
  trying: "Trying on",
  checking: "Checking",
  done: "Done",
  failed: "Failed",
};

export const ATTRIBUTE_WORD: Record<AttributeName, string> = {
  colour: "Colour",
  pattern: "Pattern",
  neckline: "Neckline",
  sleeves: "Sleeves",
  length: "Length",
  details: "Details",
};

export const ATTRIBUTE_ORDER: AttributeName[] = [
  "colour",
  "pattern",
  "neckline",
  "sleeves",
  "length",
  "details",
];

export const IMAGE_KIND_WORD = {
  on_model: "on-model photo",
  ghost_mannequin: "ghost mannequin photo",
  hanger: "hanger photo",
  flat_lay: "flat lay",
  close_up: "close-up",
  lifestyle: "lifestyle photo",
} as const;

/** True while the product still has work running on the server. */
export function isWorking(stage: ProductStage): boolean {
  return stage !== "done" && stage !== "failed";
}

/** Stages that show the 2px loading bar (DESIGN.md ## Motion). */
export function showsBar(stage: ProductStage): boolean {
  return stage === "picking" || stage === "trying" || stage === "checking";
}

export function retryLabel(product: RunProduct): string {
  if (product.retry?.kind === "next_image") return "Try next photo";
  return "Try again";
}

export function resultAlt(name: string): string {
  return `AI-made try-on of ${name} on the reference model`;
}
