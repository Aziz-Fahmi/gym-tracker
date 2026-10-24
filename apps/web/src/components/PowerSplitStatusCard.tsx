import { DAY_FOCUS } from "../lib/powerSplitDisplay";

// The colored "Week X, Day Y of 4" card — originally Day view only, now
// shared with Sheet view too so both views read the same "where am I"
// status the same way. `doneDays` just needs to report which of 1-4 are
// done; which exact set that is (vs. plain count) is only needed so the
// bar order matches Day view's day-tab order exactly.
export function PowerSplitStatusCard({
  weekNumber,
  totalWeeks,
  isDeload,
  dayId,
  doneDays,
}: {
  weekNumber: number;
  totalWeeks: number;
  isDeload: boolean;
  dayId: number;
  doneDays: Set<number>;
}) {
  return (
    <div
      className="rounded-2xl p-3.5 flex flex-col gap-2.5"
      style={{ background: "linear-gradient(135deg, color-mix(in oklab, var(--neon) 16%, var(--color-neutral-900)), var(--color-neutral-900))" }}
    >
      <div className="flex items-center justify-between">
        <span className="text-[15px] font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          {isDeload ? "Deload week" : `Week ${weekNumber} of ${totalWeeks}`}
        </span>
        <span className="text-xs font-semibold px-2.5 py-1 rounded-full shrink-0" style={{ background: "var(--neon)", color: "#0a0a0a" }}>
          Day {dayId} of 4
        </span>
      </div>
      <div className="text-[13px]" style={{ color: "var(--color-neutral-400)" }}>
        {DAY_FOCUS[dayId]}
      </div>
      <div className="flex gap-1.5">
        {[1, 2, 3, 4].map((d) => (
          <span
            key={d}
            className="flex-1 h-1.5 rounded-full"
            style={{ background: doneDays.has(d) ? "var(--neon)" : d === dayId ? "var(--color-neutral-500)" : "var(--color-neutral-800)" }}
          />
        ))}
      </div>
    </div>
  );
}
