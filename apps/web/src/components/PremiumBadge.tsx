import { Sparkle } from "@phosphor-icons/react";

// Shared "this is a premium feature" pill — same shape/weight as RoutineCards'
// "531" program badge, just neon-filled instead of outlined so it reads as a
// highlight rather than a neutral tag. Reused anywhere a premium-only
// section needs to visibly announce itself (MeasurementsCard, the program
// generator entry point, the famous-programs catalog).
//
// `compact` shrinks the pill's own box (padding) for tight spots like
// WorkoutHub's nav card or the Smart Plan page header — the text and icon
// stay the same size either way, only the surrounding box tightens up.
export function PremiumBadge({ compact = false }: { compact?: boolean } = {}) {
  return (
    <span
      className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-[0.04em] rounded-full shrink-0 ${compact ? "px-1.5 py-[1px]" : "px-2 py-0.5"}`}
      style={{ background: "var(--neon)", color: "#0a0a0a" }}
    >
      <Sparkle size={10} weight="fill" />
      Premium
    </span>
  );
}
