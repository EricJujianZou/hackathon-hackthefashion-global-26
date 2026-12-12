import { describe, expect, it } from "vitest";
import type { CheckAttribute } from "@/lib/types";
import { isUnchanged, meanDifference } from "@/lib/server/unchanged";
import { allMismatch, decideVerdict, verdictReason } from "@/lib/server/verdict";
import { ALL_MATCH, jpeg, png } from "./helpers";

const match = ALL_MATCH as CheckAttribute[];
const withStatus = (name: string, status: CheckAttribute["status"]) =>
  match.map((a) => (a.name === name ? { ...a, status, note: `${name} ${status}` } : a));

describe("verdict rules", () => {
  const ranked = ["p-1", "p-2", "p-3"];
  it.each([
    ["all match", match, false, ["p-1"], "ready"],
    ["details unclear only", withStatus("details", "unclear"), false, ["p-1"], "ready"],
    ["colour unclear, photo left", withStatus("colour", "unclear"), false, ["p-1"], "fix_image"],
    ["pattern unclear, photo left", withStatus("pattern", "unclear"), false, ["p-1"], "fix_image"],
    ["one mismatch, photo left", withStatus("sleeves", "mismatch"), false, ["p-1"], "fix_image"],
    ["one mismatch, no photo left", withStatus("sleeves", "mismatch"), false, ["p-1", "p-2", "p-3"], "leave_off"],
    ["unchanged result, photo left", match, true, ["p-1"], "fix_image"],
    ["unchanged result, no photo left", match, true, ranked, "leave_off"],
    ["all mismatch, photo left", allMismatch("x"), false, ["p-1", "p-2"], "fix_image"],
  ] as const)("%s gives %s", (_label, attributes, unchanged, used, expected) => {
    expect(
      decideVerdict({ attributes: attributes as CheckAttribute[], unchanged, rankedImageIds: ranked, usedImageIds: [...used] }),
    ).toBe(expected);
  });

  it("gives no reason for ready and a one-line reason otherwise", () => {
    expect(verdictReason("ready", "Looks right", match)).toBeNull();
    const reason = verdictReason("fix_image", "Stripes missing, the shirt is plain navy", withStatus("pattern", "mismatch"));
    expect(reason).toBeTruthy();
    expect(reason).not.toContain("\n");
  });
});

describe("unchanged test", () => {
  it("finds the same photo unchanged and a different photo changed", async () => {
    const person = await jpeg(400, 600, { r: 200, g: 120, b: 80 });
    expect(await isUnchanged(person, person)).toBe(true);
    const other = await png(512, 768, { r: 20, g: 40, b: 200 });
    expect(await meanDifference(other, person)).toBeGreaterThan(6);
    expect(await isUnchanged(other, person)).toBe(false);
  });

  it("treats a re-encoded copy at another size as unchanged", async () => {
    const person = await jpeg(400, 600, { r: 200, g: 120, b: 80 });
    const sharp = (await import("sharp")).default;
    const copy = await sharp(person).resize(800, 1200).png().toBuffer();
    expect(await isUnchanged(copy, person)).toBe(true);
  });
});
