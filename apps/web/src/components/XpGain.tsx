import { useEffect, useMemo, useState } from "react";
import { Barbell, Fire, Flame, Trophy } from "@phosphor-icons/react";
import { XpGainResult } from "../api";
import { CelebrationOverlay } from "./PRCelebration";
import { BadgeCrest } from "./BadgeCrest";

const KIND_ICON = { workout: Barbell, activity: Fire, pr: Trophy, streak: Flame } as const;
const KIND_COLOR = { workout: "var(--neon)", activity: "#67e8f9", pr: "#fde047", streak: "#fb923c" } as const;

// Short, varied lines so the same card doesn't read identically every single
// workout — picked once per mount, not re-rolled on re-render.
const KEEP_GOING_LINES = [
  "Another one in the bank.",
  "Consistency is the whole game.",
  "That's how it adds up.",
  "Small gains, same direction.",
  "Future you says thanks.",
];
const LEVEL_UP_LINES = ["That's a new level on you.", "Look at that — leveled up.", "Growth, confirmed."];
const TIER_UP_LINES = ["New tier unlocked. Keep climbing.", "You've outgrown the last rank.", "A whole new rank, just like that."];

function useMotivationalLine(pool: string[]) {
  return useMemo(() => pool[Math.floor(Math.random() * pool.length)], [pool]);
}

// The "+N XP" breakdown + animated level-progress bar shown at the bottom of
// the finish-workout and finish-activity screens — detailed (every XP
// source gets its own line) but capped at a glance: a handful of rows, one
// bar, one caption, never a wall of numbers.
export function XpGainCard({ xpGain }: { xpGain: XpGainResult }) {
  const { breakdown, totalGained, levelAfter, leveledUp, xpIntoLevel, xpForNextLevel, badge, weekStreak, xpMultiplier } = xpGain;
  const line = useMotivationalLine(leveledUp ? LEVEL_UP_LINES : KEEP_GOING_LINES);

  // Bar animates from where it was before this session's gain to where it
  // is now — starts at the "before" width, then grows on mount.
  const pctAfter = Math.min(100, Math.round((xpIntoLevel / xpForNextLevel) * 100));
  const pctBefore = leveledUp ? 0 : Math.max(0, Math.round(((xpIntoLevel - totalGained) / xpForNextLevel) * 100));
  const [barPct, setBarPct] = useState(pctBefore);
  useEffect(() => {
    const t = requestAnimationFrame(() => setBarPct(pctAfter));
    return () => cancelAnimationFrame(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="flex flex-col gap-3 rounded-2xl p-4" style={{ background: "var(--color-neutral-900)", border: "1px solid var(--color-neutral-800)" }}>
      <div className="flex items-center justify-between">
        <span className="text-[11px] uppercase tracking-[0.08em]" style={{ color: "var(--color-neutral-500)" }}>
          Experience earned
        </span>
        <span className="animate-gt-xp-pop text-xl font-bold" style={{ fontFamily: "var(--font-display)", color: "var(--neon)" }}>
          +{totalGained} XP
        </span>
      </div>

      {xpMultiplier > 1 && (
        <span
          className="flex items-center gap-1.5 self-start text-[11px] font-semibold px-2 py-1 rounded-full"
          style={{ background: "color-mix(in oklab, #fb923c 16%, transparent)", color: "#fb923c" }}
        >
          <Flame size={12} weight="fill" />
          {weekStreak}-week streak · {xpMultiplier}x XP
        </span>
      )}

      <div className="flex flex-col gap-1.5">
        {breakdown.map((item, i) => {
          const Icon = KIND_ICON[item.kind];
          return (
            <div
              key={i}
              className="flex items-center gap-2 text-[13px] animate-gt-rise"
              style={{ color: "var(--color-neutral-300)", animationDelay: `${i * 0.08}s` }}
            >
              <Icon size={15} weight="bold" color={KIND_COLOR[item.kind]} />
              <span className="flex-1">{item.label}</span>
              <span className="font-semibold" style={{ color: KIND_COLOR[item.kind] }}>
                +{item.amount}
              </span>
            </div>
          );
        })}
      </div>

      <div className="flex items-center gap-2.5">
        <BadgeCrest gradientFrom={badge.gradientFrom} gradientTo={badge.gradientTo} icon={badge.icon} size={28} />
        <div className="flex-1 flex flex-col gap-1">
          <div className="flex items-center justify-between text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
            <span style={{ color: badge.color }}>
              {badge.name} · Lv {levelAfter}
            </span>
            <span>
              {xpIntoLevel} / {xpForNextLevel} XP
            </span>
          </div>
          <div className="h-2 rounded-full overflow-hidden" style={{ background: "var(--color-neutral-800)" }}>
            <div
              className="gt-xp-bar-fill h-full rounded-full"
              style={{ width: `${barPct}%`, background: `linear-gradient(90deg, ${badge.gradientFrom}, ${badge.gradientTo})` }}
            />
          </div>
        </div>
      </div>

      <span className="text-[12px] text-center" style={{ color: "var(--color-neutral-400)" }}>
        {line}
      </span>
    </div>
  );
}

// The bigger, interrupting moment reserved for an actual tier change (e.g.
// Rookie -> Novice) — reuses the same confetti-burst shell as a PR
// celebration so leveling up feels distinct from the routine per-workout
// card above, which fires every time.
export function LevelUpBurst({ xpGain, onDone }: { xpGain: XpGainResult; onDone: () => void }) {
  const line = useMotivationalLine(TIER_UP_LINES);
  return (
    <CelebrationOverlay
      icon={<BadgeCrest gradientFrom={xpGain.badge.gradientFrom} gradientTo={xpGain.badge.gradientTo} icon={xpGain.badge.icon} size={44} />}
      title={`Level ${xpGain.levelAfter} — ${xpGain.badge.name}`}
      subtitle={line}
      onDone={onDone}
    />
  );
}
