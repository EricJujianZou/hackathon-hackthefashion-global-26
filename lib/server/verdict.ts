import "server-only";
import type { AttributeName, CheckAttribute, Verdict } from "@/lib/types";

// The verdict comes from fixed rules, not from the model (ARCH.md, POST /api/runs, step 3):
//   ready      no attribute is mismatch, colour and pattern are both match, and the result is not unchanged
//   fix_image  otherwise, when rankedImageIds has a photo no attempt of this product has used
//   leave_off  otherwise

export const ATTRIBUTE_NAMES: AttributeName[] = ["colour", "pattern", "neckline", "sleeves", "length", "details"];

export const UNCHANGED_NOTE = "Result is the unchanged photo";
export const UNCHANGED_REASON = "The try-on returned the photo unchanged";
export const GARMENT_REJECTED_REASON = "Clothsy cannot try on this photo";
export const NO_USABLE_PHOTO_REASON = "No photo shows the whole garment";

export function decideVerdict(input: {
  attributes: CheckAttribute[];
  unchanged: boolean;
  rankedImageIds: string[];
  usedImageIds: string[];
}): Verdict {
  const status = (name: AttributeName) => input.attributes.find((a) => a.name === name)?.status;
  const anyMismatch = input.attributes.some((a) => a.status === "mismatch");
  if (!input.unchanged && !anyMismatch && status("colour") === "match" && status("pattern") === "match") return "ready";
  const used = new Set(input.usedImageIds);
  if (input.rankedImageIds.some((id) => !used.has(id))) return "fix_image";
  return "leave_off";
}

export function allMismatch(note: string): CheckAttribute[] {
  return ATTRIBUTE_NAMES.map((name) => ({ name, status: "mismatch" as const, note }));
}

// One entry per attribute in the fixed order; a missing one is "unclear".
export function normaliseAttributes(list: CheckAttribute[]): CheckAttribute[] {
  return ATTRIBUTE_NAMES.map((name) => {
    const found = list.find((a) => a.name === name);
    return found
      ? { name, status: found.status, note: clip(found.note, 80) }
      : { name, status: "unclear" as const, note: "Not checked" };
  });
}

/** Shortens text to at most max characters, on a word boundary when one is close. */
export function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return (space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:]+$/, "");
}

/** The one-line reason: null for ready, else the model's reason or the first mismatch note. */
export function verdictReason(verdict: Verdict, reason: string, attributes: CheckAttribute[]): string | null {
  if (verdict === "ready") return null;
  const text = reason.trim() || attributes.find((a) => a.status === "mismatch")?.note || "The result does not match the product photo";
  return clip(text, 90);
}
