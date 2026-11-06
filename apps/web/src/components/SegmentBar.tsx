// Discrete segmented progress bar — one pill-shaped segment per unit
// (week or day), filled solid up to `filled`. This is the Power Split
// plan builder's own progress style (PowerSplitHub's week bar,
// PowerSplitWeeks' day bar) — reused wherever else the app shows a
// Power Split block's week/day position, so it reads as the same concept
// everywhere instead of a different progress visual per screen.
export function SegmentBar({
  total,
  filled,
  // Dims the current (last filled) segment instead of a solid fill, for
  // screens showing "where you are" (a position) rather than "how much is
  // done" (a count) — see PowerSplitHub's week bar vs. PowerSplitWeeks'
  // day-done bar for the two cases this distinguishes.
  dimCurrent = false,
}: {
  total: number;
  filled: number;
  dimCurrent?: boolean;
}) {
  return (
    <div className="flex items-center gap-1">
      {Array.from({ length: total }, (_, i) => i + 1).map((n) => (
        <span
          key={n}
          className="flex-1 h-1.5 rounded-full"
          style={{
            background: n <= filled ? "var(--neon)" : "var(--color-neutral-800)",
            opacity: dimCurrent && n === filled ? 0.55 : 1,
          }}
        />
      ))}
    </div>
  );
}
