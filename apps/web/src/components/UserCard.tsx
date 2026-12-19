import { memo, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Barbell, Cake, CaretDown, Crown, Flame, HourglassMedium, Info, Medal, PencilSimple, Ruler, Scales, Trophy } from "@phosphor-icons/react";
import { getPublicUserRank, getRank, LevelBadge, RankSnapshot, type PublicUserDto, type UserDto } from "../api";
import { calculateAge } from "../lib/age";
import { toDisplayWeight, WeightUnit } from "../lib/units";
import { CardBackgroundArt } from "./cardBackgrounds";
import { cardColorStyle } from "./cardColors";
import { BadgeCrest } from "./BadgeCrest";
import { MediaViewer } from "./MediaViewer";
import { LevelLadderSheet } from "./LevelLadderSheet";
import { useT } from "../i18n/I18nContext";

const AVATAR_EXPANDED = 116;
const AVATAR_COLLAPSED = 86;
// Scaled down from the original 52px/140px frame ratio, so the fallback
// initial letter stays proportioned to the smaller circle instead of looking
// oversized relative to it.
const INITIAL_FONT_SIZE = Math.round(52 * (AVATAR_EXPANDED / 140));

export interface BestLift {
  exerciseId: string;
  name: string;
  // Real logged 1-rep PR only — null when the user picked this exercise to
  // feature but hasn't logged a true single yet.
  oneRM: number | null;
}

// The at-a-glance "who is this" card at the top of Profile — photo, bio and
// the handful of numbers someone actually cares to show off (body stats,
// best lifts, consistency). Starts collapsed to a compact strip (avatar,
// name, the three body-stat highlights) so it doesn't dominate the page on
// load; tapping it expands to the full card with bio/best-lifts/streak.
export const UserCard = memo(function UserCard({
  user,
  weightUnit,
  latestWeightKg,
  bestLifts,
  weekStreak,
  hoursTrained,
  workoutsCompleted,
  editable = true,
}: {
  user: UserDto | PublicUserDto;
  weightUnit: WeightUnit;
  latestWeightKg: number | null;
  bestLifts: BestLift[];
  weekStreak: number;
  hoursTrained: number;
  workoutsCompleted: number;
  // False when rendering someone else's profile read-only (see PublicProfile.tsx).
  editable?: boolean;
}) {
  const { t } = useT();
  const [expanded, setExpanded] = useState(false);
  const [viewingPhoto, setViewingPhoto] = useState(false);
  const displayName = user.name || (editable ? t("card.you") : user.handle ?? t("card.user"));
  const initial = displayName[0]?.toUpperCase() ?? "?";
  const medalColors = ["#ffd54a", "#c8ccd4", "#d79a5c"];
  const colorStyle = cardColorStyle(user.cardColor);

  // Self-fetching, like RankCard used to be — the owner's own card asks
  // /api/rank and gets the full snapshot (XP, next-level target, lift
  // standards), which is what lets the XP bar below only ever show on your
  // own card. A read-only viewer on someone else's profile asks the public
  // per-handle variant instead (same visibility rule as their
  // sessions/programs), which deliberately only returns {level, badge} —
  // not enough to render an XP bar, so that case falls back to the plain pill.
  const [rank, setRank] = useState<RankSnapshot | { level: number; badge: LevelBadge } | null>(null);
  const [showLadder, setShowLadder] = useState(false);
  useEffect(() => {
    if (editable) {
      getRank()
        .then(setRank)
        .catch(() => {});
    } else if (user.handle) {
      getPublicUserRank(user.handle)
        .then(setRank)
        .catch(() => {});
    }
  }, [editable, user.handle]);
  const fullRank = rank && "xpForNextLevel" in rank ? rank : null;
  const xpPct = fullRank && fullRank.xpForNextLevel > 0 ? Math.min(100, Math.round((fullRank.xpIntoLevel / fullRank.xpForNextLevel) * 100)) : 0;

  return (
    <>
    <div
      className="relative mx-4 rounded-[28px] overflow-hidden animate-gt-fade"
      style={{
        background: colorStyle.background,
        border: colorStyle.border,
        boxShadow: "0 16px 40px -16px rgba(0,0,0,.55)",
        animationDuration: "0.2s",
      }}
    >
      {/* Ambient glow blob — purely decorative, clipped by the card's own overflow:hidden */}
      <div
        aria-hidden
        className="absolute rounded-full pointer-events-none"
        style={{ width: 180, height: 180, top: -70, right: -60, background: colorStyle.glow, filter: "blur(46px)", opacity: 0.5 }}
      />

      {editable && (
        <Link
          to="/settings/account?edit=1"
          aria-label={t("card.editProfile")}
          onClick={(e) => e.stopPropagation()}
          className="absolute top-3.5 right-3.5 z-10 w-9 h-9 rounded-full flex items-center justify-center"
          style={{ background: "color-mix(in oklab, var(--color-bg) 55%, transparent)", backdropFilter: "blur(8px)" }}
        >
          <PencilSimple size={15} weight="bold" color="var(--color-text)" />
        </Link>
      )}

      <button onClick={() => setExpanded((v) => !v)} className="relative w-full flex flex-col items-center gap-2 pt-7 pb-4 px-5 text-center">
        {/* Outer box reserves the real (small) footprint during layout, with
            a cheap width/height transition that only has to reflow this one
            box's flex siblings. The ornate avatar frame inside is always laid
            out at the EXPANDED size and visually scaled down with a
            composited `transform` instead — animating that frame's own
            width/height directly (what this used to do) forced the browser
            to recompute its SVG geometry every frame, which is what actually
            read as "laggy" on tap, and only got worse once the avatar grew. */}
        <div
          style={{
            width: expanded ? AVATAR_EXPANDED : AVATAR_COLLAPSED,
            height: expanded ? AVATAR_EXPANDED : AVATAR_COLLAPSED,
            transition: "width 0.25s cubic-bezier(0.2, 0.8, 0.2, 1), height 0.25s cubic-bezier(0.2, 0.8, 0.2, 1)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            // The frame art inside (CardBackgroundArt) renders at 1.6x this
            // box's size by design (room for rings/spikes around the photo),
            // so it visually overflows this reserved footprint on every side.
            // Pin it to its own stacking layer below the name/bio text right
            // underneath, so an ornate frame's spikes never paint over them.
            position: "relative",
            zIndex: 0,
          }}
        >
          <div
            style={{
              width: AVATAR_EXPANDED,
              height: AVATAR_EXPANDED,
              transform: `scale(${(expanded ? AVATAR_EXPANDED : AVATAR_COLLAPSED) / AVATAR_EXPANDED})`,
              transformOrigin: "center",
              transition: "transform 0.25s cubic-bezier(0.2, 0.8, 0.2, 1)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <CardBackgroundArt id={user.cardBackground} cardColor={user.cardColor} size={AVATAR_EXPANDED}>
              <div
                className="rounded-full flex items-center justify-center font-bold overflow-hidden shrink-0 w-full h-full"
                style={{
                  fontSize: INITIAL_FONT_SIZE,
                  border: "3px solid var(--neon)",
                  background: "var(--color-neutral-900)",
                  boxShadow: "0 0 0 5px color-mix(in oklab, var(--neon) 16%, transparent)",
                }}
              >
                {user.pictureUrl ? (
                  <span
                    role="button"
                    tabIndex={0}
                    aria-label={t("card.viewPhoto")}
                    onClick={(e) => {
                      e.stopPropagation();
                      setViewingPhoto(true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter" && e.key !== " ") return;
                      e.stopPropagation();
                      e.preventDefault();
                      setViewingPhoto(true);
                    }}
                    className="w-full h-full"
                  >
                    <img src={user.pictureUrl} alt="" className="w-full h-full object-cover" />
                  </span>
                ) : (
                  <span style={{ color: "var(--color-accent)" }}>{initial}</span>
                )}
              </div>
            </CardBackgroundArt>
          </div>
        </div>

        <div className="relative flex flex-col items-center gap-0.5" style={{ zIndex: 1 }}>
          <span className="text-[20px] font-semibold leading-tight" style={{ fontFamily: "var(--font-display)" }}>
            {displayName}
          </span>
          {fullRank ? (
            <span
              className="flex items-center gap-2 mt-1 h-10 pl-1.5 pr-2 rounded-full w-full max-w-[260px]"
              style={{ background: "color-mix(in oklab, var(--color-bg) 55%, transparent)" }}
            >
              <BadgeCrest gradientFrom={fullRank.badge.gradientFrom} gradientTo={fullRank.badge.gradientTo} icon={fullRank.badge.icon} size={26} />
              <span className="flex-1 min-w-0 flex flex-col gap-1">
                <span className="flex items-center justify-between text-[12px] leading-none">
                  <span className="font-semibold" style={{ color: fullRank.badge.color }}>
                    Lvl {fullRank.level} · {fullRank.badge.name}
                  </span>
                  <span style={{ color: "var(--color-neutral-500)" }}>{xpPct}%</span>
                </span>
                <span className="h-2 rounded-full overflow-hidden" style={{ background: "var(--color-neutral-900)" }}>
                  <span className="block h-full rounded-full" style={{ width: `${xpPct}%`, background: "var(--neon)" }} />
                </span>
              </span>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setShowLadder(true);
                }}
                className="shrink-0 w-7 h-7 rounded-full flex items-center justify-center"
                style={{ color: "var(--color-neutral-500)" }}
                aria-label="Level ladder"
              >
                <Info size={15} />
              </button>
            </span>
          ) : (
            rank && (
              <span
                className="flex items-center gap-1.5 mt-1 h-8 pl-1.5 pr-3 rounded-full"
                style={{ background: "color-mix(in oklab, var(--color-bg) 55%, transparent)" }}
              >
                <BadgeCrest gradientFrom={rank.badge.gradientFrom} gradientTo={rank.badge.gradientTo} icon={rank.badge.icon} size={22} />
                <span className="text-[13px] font-semibold" style={{ color: rank.badge.color }}>
                  Lvl {rank.level} · {rank.badge.name}
                </span>
              </span>
            )
          )}
          {expanded && user.bio && (
            <span className="text-[13px] leading-snug text-balance max-w-[280px]" style={{ color: "var(--color-neutral-300)" }}>
              {user.bio}
            </span>
          )}
        </div>

        {/* Body stats — visible even while collapsed, the "highlight" of the card */}
        <div className="flex items-stretch gap-2 w-full mt-1">
          <StatPill
            icon={<Cake size={16} weight="fill" />}
            value={user.birthday ? String(calculateAge(user.birthday)) : user.age != null ? String(user.age) : "-"}
            label={t("card.age")}
          />
          <StatPill icon={<Ruler size={16} weight="fill" />} value={user.heightCm != null ? `${user.heightCm}` : "-"} unit={user.heightCm != null ? "cm" : undefined} label={t("card.height")} />
          <StatPill
            icon={<Scales size={16} weight="fill" />}
            value={latestWeightKg != null ? String(toDisplayWeight(latestWeightKg, weightUnit)) : "-"}
            unit={latestWeightKg != null ? weightUnit : undefined}
            label={t("card.weight")}
          />
        </div>

        <span
          className="flex items-center gap-1 mt-1 h-7 px-3 rounded-full text-[12px] font-semibold"
          style={{ background: "color-mix(in oklab, var(--neon) 14%, transparent)", color: "var(--color-accent)" }}
        >
          {expanded ? t("card.showLess") : t("card.showMore")}
          <CaretDown size={13} weight="bold" style={{ transform: expanded ? "rotate(180deg)" : undefined, transition: "transform .2s" }} />
        </span>
      </button>

      {/* `relative` here matters: CardBackgroundArt above is `position:
          absolute`, which paints in a later stacking layer than ordinary
          static-flow boxes — without this, the full-bleed background art
          painted on TOP of this (unpositioned) section and hid it
          completely whenever a creature background was picked.

          This used to animate open/closed via `grid-template-rows: 0fr/1fr`,
          which looks smooth in principle but forces the browser to
          recompute layout for every element inside on every animation
          frame (not just a composited transform/opacity) — on this card
          that's the avatar, best-lifts grid and stat pills all reflowing
          40+ times over the transition, which is what actually read as
          "laggy" on open. Unmounting the content when collapsed and
          fading/rising it in with the same composited `gtRise` keyframe
          used elsewhere avoids animating layout at all. */}
      {expanded && (
        <div className="relative animate-gt-rise" style={{ animationDuration: "0.25s" }}>
          <div className="h-px mx-5" style={{ background: "color-mix(in oklab, var(--color-neutral-700) 70%, transparent)" }} />

          {/* Best lifts */}
          <div className="px-5 pt-4 pb-1">
            <div className="flex items-center gap-1.5 mb-2.5">
              <Trophy size={15} weight="fill" color="var(--color-accent)" />
              <span className="text-[13px] font-semibold" style={{ color: "var(--color-neutral-300)" }}>
                {t("card.best1RMs")}
              </span>
            </div>
            {bestLifts.length > 0 ? (
              <div className="grid grid-cols-3 gap-2">
                {bestLifts.map((lift, i) => (
                  <Link
                    key={lift.exerciseId}
                    to={`/exercise/${lift.exerciseId}`}
                    className="flex flex-col items-center gap-1 rounded-2xl py-2.5 px-1.5"
                    style={{ background: "color-mix(in oklab, var(--color-bg) 55%, transparent)" }}
                  >
                    <Medal size={18} weight="fill" color={medalColors[i] ?? medalColors[2]} />
                    <span className="text-[15px] font-semibold leading-none" style={{ fontFamily: "var(--font-display)" }}>
                      {lift.oneRM != null ? `${toDisplayWeight(lift.oneRM, weightUnit)}${weightUnit}` : "-"}
                    </span>
                    <span className="text-[10.5px] leading-tight text-center line-clamp-1" style={{ color: "var(--color-neutral-500)" }}>
                      {lift.name}
                    </span>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="flex items-center gap-1.5 py-2 text-xs" style={{ color: "var(--color-neutral-500)" }}>
                <Crown size={14} />
                {t("card.logTrueOneRM")}
              </div>
            )}
          </div>

          {/* Consistency */}
          <div className="grid grid-cols-3 gap-2 px-5 pt-3 pb-5">
            <div className="flex flex-col items-center gap-1.5 px-2 py-2.5 rounded-2xl text-center" style={{ background: "color-mix(in oklab, var(--color-bg) 55%, transparent)" }}>
              <span className="w-8 h-8 shrink-0 rounded-full flex items-center justify-center" style={{ background: "color-mix(in oklab, var(--neon) 18%, transparent)" }}>
                <Flame size={16} weight="fill" color="var(--color-accent)" />
              </span>
              <div className="flex flex-col leading-tight min-w-0">
                <span className="text-[15px] font-semibold" style={{ fontFamily: "var(--font-display)" }}>
                  {weekStreak}
                </span>
                <span className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
                  {weekStreak === 1 ? t("profile.week") : t("profile.weeks")}
                </span>
              </div>
            </div>
            <div className="flex flex-col items-center gap-1.5 px-2 py-2.5 rounded-2xl text-center" style={{ background: "color-mix(in oklab, var(--color-bg) 55%, transparent)" }}>
              <span className="w-8 h-8 shrink-0 rounded-full flex items-center justify-center" style={{ background: "color-mix(in oklab, var(--neon) 18%, transparent)" }}>
                <Barbell size={16} weight="fill" color="var(--color-accent)" />
              </span>
              <div className="flex flex-col leading-tight min-w-0">
                <span className="text-[15px] font-semibold" style={{ fontFamily: "var(--font-display)" }}>
                  {workoutsCompleted}
                </span>
                <span className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
                  {t("profile.workouts")}
                </span>
              </div>
            </div>
            <div className="flex flex-col items-center gap-1.5 px-2 py-2.5 rounded-2xl text-center" style={{ background: "color-mix(in oklab, var(--color-bg) 55%, transparent)" }}>
              <span className="w-8 h-8 shrink-0 rounded-full flex items-center justify-center" style={{ background: "color-mix(in oklab, var(--neon) 18%, transparent)" }}>
                <HourglassMedium size={16} weight="fill" color="var(--color-accent)" />
              </span>
              <div className="flex flex-col leading-tight min-w-0">
                <span className="text-[15px] font-semibold" style={{ fontFamily: "var(--font-display)" }}>
                  {Math.round(hoursTrained)}h
                </span>
                <span className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
                  {t("card.trained")}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
    {viewingPhoto && user.pictureUrl && (
      <MediaViewer items={[{ url: user.pictureUrl, type: "image" }]} initialIndex={0} onClose={() => setViewingPhoto(false)} />
    )}
    {showLadder && fullRank && (
      <LevelLadderSheet
        currentLevel={fullRank.level}
        currentXp={fullRank.xp}
        ladder={fullRank.levelLadder}
        breakdown={fullRank.xpBreakdown}
        weekStreak={fullRank.weekStreak}
        xpMultiplier={fullRank.xpMultiplier}
        onClose={() => setShowLadder(false)}
      />
    )}
    </>
  );
});

// Matches UserCard's collapsed footprint exactly (same height/padding/pill
// layout) so Profile can render this the instant it mounts, before `user`
// has loaded, instead of leaving a blank gap where the card will eventually
// pop in — that gap-then-pop was the actual "card shows later" complaint,
// not anything about how long the fetch itself takes.
export function UserCardSkeleton() {
  return (
    <div className="relative mx-4 rounded-[28px] overflow-hidden animate-pulse" style={{ background: "var(--color-surface)", border: "1px solid var(--color-divider)" }}>
      <div className="relative w-full flex flex-col items-center gap-2 pt-7 pb-4 px-5">
        <div className="rounded-full shrink-0" style={{ width: 68, height: 68, background: "var(--color-neutral-800)" }} />
        <div className="rounded-full" style={{ width: 120, height: 18, background: "var(--color-neutral-800)" }} />
        <div className="flex items-stretch gap-2 w-full mt-1">
          <div className="flex-1 rounded-2xl" style={{ height: 58, background: "var(--color-neutral-800)" }} />
          <div className="flex-1 rounded-2xl" style={{ height: 58, background: "var(--color-neutral-800)" }} />
          <div className="flex-1 rounded-2xl" style={{ height: 58, background: "var(--color-neutral-800)" }} />
        </div>
      </div>
    </div>
  );
}

function StatPill({ icon, value, unit, label }: { icon: React.ReactNode; value: string; unit?: string; label: string }) {
  return (
    <div className="flex-1 flex flex-col items-center gap-1 rounded-2xl py-2 px-1" style={{ background: "color-mix(in oklab, var(--color-bg) 55%, transparent)" }}>
      <span style={{ color: "var(--color-accent)" }}>{icon}</span>
      <span className="text-[14px] font-semibold leading-none" style={{ fontFamily: "var(--font-display)" }}>
        {value}
        {unit && <span className="text-[10.5px] font-medium ml-0.5">{unit}</span>}
      </span>
      <span className="text-[10px]" style={{ color: "var(--color-neutral-500)" }}>
        {label}
      </span>
    </div>
  );
}
