import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Info, Trophy } from "@phosphor-icons/react";
import { getRank, RankSnapshot } from "../api";
import { LevelLadderSheet } from "./LevelLadderSheet";
import { StrengthInfoSheet } from "./StrengthInfoSheet";
import { BadgeCrest } from "./BadgeCrest";
import { EntityImage } from "./EntityImage";
import { TIER_COLOR, TIER_ICON, TIER_LABEL } from "./strengthTierMeta";

// Self-fetching, like usePremiumStatus elsewhere — one GET on mount, no
// global store needed for a single card. Shown on Profile under the
// UserCard: Level/XP is the headline number, the four main-lift tiers give
// lifters something more specific than "number go up."
export function RankCard() {
  const [rank, setRank] = useState<RankSnapshot | null>(null);
  const [showLadder, setShowLadder] = useState(false);
  const [showStrengthInfo, setShowStrengthInfo] = useState(false);

  useEffect(() => {
    getRank()
      .then(setRank)
      .catch(() => {});
  }, []);

  if (!rank) return null;

  const pct = rank.xpForNextLevel > 0 ? Math.min(100, Math.round((rank.xpIntoLevel / rank.xpForNextLevel) * 100)) : 0;

  return (
    <div className="mx-4 rounded-[22px] p-4 flex flex-col gap-3.5" style={{ background: "var(--color-surface)" }}>
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-sm font-semibold">
          <Trophy size={15} weight="fill" color="var(--color-accent)" />
          Rank
        </span>
        <button
          onClick={() => setShowLadder(true)}
          className="shrink-0 w-7 h-7 rounded-full flex items-center justify-center -mr-1"
          style={{ color: "var(--color-neutral-500)" }}
          aria-label="Level ladder"
        >
          <Info size={16} />
        </button>
      </div>

      <div className="flex items-center gap-3">
        <div className="relative shrink-0">
          <BadgeCrest gradientFrom={rank.badge.gradientFrom} gradientTo={rank.badge.gradientTo} icon={rank.badge.icon} size={52} />
          <span
            className="absolute -bottom-1 -right-1.5 min-w-[22px] h-[22px] px-1 rounded-full flex items-center justify-center text-[11px] font-bold"
            style={{ background: "var(--color-surface)", border: `1.5px solid ${rank.badge.gradientTo}`, color: "var(--color-text)" }}
          >
            {rank.level}
          </span>
        </div>
        <div className="flex-1 min-w-0 flex flex-col gap-1">
          <div className="flex items-center justify-between text-xs" style={{ color: "var(--color-neutral-500)" }}>
            <span style={{ color: rank.badge.color }} className="font-semibold">
              {rank.badge.name}
            </span>
            <span>
              {rank.xpIntoLevel} / {rank.xpForNextLevel} XP
            </span>
          </div>
          <div className="h-2 rounded-full overflow-hidden" style={{ background: "var(--color-neutral-900)" }}>
            <div className="h-full rounded-full" style={{ width: `${pct}%`, background: "var(--neon)" }} />
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between -mb-1">
        <span className="text-[11px] uppercase tracking-[0.08em]" style={{ color: "var(--color-neutral-500)" }}>
          Main Lifts
        </span>
        <button
          onClick={() => setShowStrengthInfo(true)}
          className="shrink-0 w-6 h-6 rounded-full flex items-center justify-center -mr-1"
          style={{ color: "var(--color-neutral-500)" }}
          aria-label="How lift tiers are calculated"
        >
          <Info size={14} />
        </button>
      </div>

      <div className="flex flex-col gap-1.5">
        {rank.lifts.map((lift) => {
          const TierIcon = TIER_ICON[lift.tier];
          const row = (
            <div className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl" style={{ background: "var(--color-neutral-900)" }}>
              <div className="shrink-0 w-9 h-9 rounded-lg overflow-hidden">
                {lift.image ? (
                  <EntityImage name={lift.image.name} imageUrl={lift.image.imageUrl} thumbPath={lift.image.thumbPath} demoImageUrl={lift.image.demoImageUrl} />
                ) : (
                  <div className="w-full h-full rounded-lg" style={{ background: "var(--color-neutral-800)" }} />
                )}
              </div>
              <span className="flex-1 text-xs" style={{ color: "var(--color-neutral-400)" }}>
                {lift.label}
              </span>
              <span className="flex items-center gap-1 text-xs font-semibold shrink-0" style={{ color: TIER_COLOR[lift.tier] }}>
                {TierIcon && <TierIcon size={11} weight="fill" />}
                {TIER_LABEL[lift.tier]}
              </span>
            </div>
          );
          return lift.exerciseId ? (
            <Link key={lift.key} to={`/exercise/${lift.exerciseId}`}>
              {row}
            </Link>
          ) : (
            <div key={lift.key}>{row}</div>
          );
        })}
      </div>

      {showLadder && (
        <LevelLadderSheet
          currentLevel={rank.level}
          currentXp={rank.xp}
          ladder={rank.levelLadder}
          breakdown={rank.xpBreakdown}
          onClose={() => setShowLadder(false)}
        />
      )}
      {showStrengthInfo && <StrengthInfoSheet standards={rank.liftStandards} onClose={() => setShowStrengthInfo(false)} />}
    </div>
  );
}
