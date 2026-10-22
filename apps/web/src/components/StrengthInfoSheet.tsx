import { useEffect } from "react";
import { createPortal } from "react-dom";
import { RankLiftStandards } from "../api";
import { TIER_COLOR, TIER_ICON, TIER_SHORT } from "./strengthTierMeta";

const LIFT_SHORT: Record<string, string> = {
  squat: "Squat",
  bench: "Bench",
  deadlift: "Deadlift",
  ohp: "OHP",
};

// Same bottom-sheet shell as LevelLadderSheet/MeasurementsSheet. A
// comparison table (lift × tier) instead of a long stack of pill lists —
// the whole standard fits one glance instead of a scroll.
export function StrengthInfoSheet({ standards, onClose }: { standards: RankLiftStandards; onClose: () => void }) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const scaled = standards.sex === "female";
  const liftKeys = Object.keys(standards.ratios) as Array<keyof RankLiftStandards["ratios"]>;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end animate-gt-fade" style={{ background: "rgba(0,0,0,.6)" }} onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg mx-auto flex flex-col gap-3 p-4 pb-4 animate-gt-sheet max-h-[85vh]"
        style={{ background: "var(--color-surface)", borderRadius: "24px 24px 0 0" }}
      >
        <div className="w-9 h-1 rounded-full mx-auto shrink-0" style={{ background: "var(--color-neutral-700)" }} />
        <div className="text-base font-semibold text-center shrink-0">How your lift tiers are calculated</div>

        <div className="flex flex-col overflow-y-auto gap-3">
          <p className="text-xs leading-relaxed" style={{ color: "var(--color-neutral-400)" }}>
            Best set → estimated 1RM → ÷ bodyweight → compared to cutoffs below.
          </p>

          <div className="overflow-x-auto -mx-1 px-1">
            <table className="w-full border-collapse text-[11px]" style={{ minWidth: 420 }}>
              <thead>
                <tr>
                  <th className="text-left pb-1.5 pr-2 font-medium" style={{ color: "var(--color-neutral-500)" }}>
                    Lift
                  </th>
                  {standards.tierNames.map((tier) => {
                    const Icon = TIER_ICON[tier];
                    return (
                      <th key={tier} className="pb-1.5 px-1 font-medium" style={{ color: "var(--color-neutral-500)" }}>
                        <div className="flex flex-col items-center gap-0.5">
                          {Icon && <Icon size={13} weight="fill" color={TIER_COLOR[tier]} />}
                          <span>{TIER_SHORT[tier]}</span>
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {liftKeys.map((key) => {
                  const cutoffs = standards.ratios[key];
                  return (
                    <tr key={key} style={{ borderTop: "1px solid var(--color-neutral-800)" }}>
                      <td className="py-2 pr-2 font-semibold whitespace-nowrap">{LIFT_SHORT[key] ?? key}</td>
                      {cutoffs.map((c, i) => (
                        <td key={i} className="py-2 px-1 text-center" style={{ color: "var(--color-neutral-300)" }}>
                          {(scaled ? c * standards.femaleScale : c).toFixed(2)}×
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col gap-1 rounded-xl p-3 text-[11px]" style={{ background: "var(--color-neutral-900)", border: "1px solid var(--color-neutral-800)" }}>
            <div className="flex items-baseline gap-1.5">
              <span className="font-semibold shrink-0" style={{ color: "var(--color-neutral-300)" }}>
                ×BW
              </span>
              <span style={{ color: "var(--color-neutral-500)" }}>multiple of bodyweight</span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="font-semibold shrink-0" style={{ color: "var(--color-neutral-300)" }}>
                1RM
              </span>
              <span style={{ color: "var(--color-neutral-500)" }}>one-rep max, estimated (Epley formula)</span>
            </div>
            {scaled && (
              <div className="flex items-baseline gap-1.5">
                <span className="font-semibold shrink-0" style={{ color: "var(--color-neutral-300)" }}>
                  ♀
                </span>
                <span style={{ color: "var(--color-neutral-500)" }}>cutoffs scaled ×{standards.femaleScale} (male ratios shown)</span>
              </div>
            )}
          </div>

          <p className="text-[11px]" style={{ color: "var(--color-neutral-600)" }}>
            Approximate estimate, not a certified standard. Untrained until both a bodyweight and a set are logged.
          </p>
        </div>

        <button onClick={onClose} className="btn-primary h-14 text-base font-semibold mt-1 shrink-0">
          Got it
        </button>
      </div>
    </div>,
    document.body
  );
}
