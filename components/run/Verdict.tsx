import { ArrowLeftRight, Check, CircleHelp, CircleMinus, X } from "lucide-react";
import type { CheckAttribute, Verdict } from "@/lib/types";
import { VERDICT_WORD } from "@/lib/client/labels";

const STROKE = 1.75;

export function VerdictIcon({ verdict, size = 16 }: { verdict: Verdict; size?: number }) {
  const props = { size, strokeWidth: STROKE, "aria-hidden": true as const };
  if (verdict === "ready") return <Check {...props} />;
  if (verdict === "fix_image") return <ArrowLeftRight {...props} />;
  return <CircleMinus {...props} />;
}

/** Verdict icon and word in the state colour, with no fill or border. */
export function VerdictStatus({
  verdict,
  size = 16,
  hideWord = false,
}: {
  verdict: Verdict;
  size?: number;
  hideWord?: boolean;
}) {
  return (
    <span className={`status v-${verdict}`} data-verdict={verdict}>
      <VerdictIcon verdict={verdict} size={size} />
      <span className={hideWord ? "visually-hidden" : "status-word"}>{VERDICT_WORD[verdict]}</span>
    </span>
  );
}

export function AttributeIcon({ status }: { status: CheckAttribute["status"] }) {
  const props = { size: 16, strokeWidth: STROKE, "aria-hidden": true as const };
  if (status === "match") return <Check {...props} className="soft" />;
  if (status === "mismatch") return <X {...props} className="v-leave_off" />;
  return <CircleHelp {...props} className="faint" />;
}

export const ATTRIBUTE_STATUS_WORD: Record<CheckAttribute["status"], string> = {
  match: "Match",
  mismatch: "Mismatch",
  unclear: "Unclear",
};
