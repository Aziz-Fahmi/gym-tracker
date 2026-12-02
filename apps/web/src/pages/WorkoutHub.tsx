import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Barbell, Books, Lightbulb, Play, PersonSimpleRun, MagicWand, Wind } from "@phosphor-icons/react";
import { getActivities, getExercises, getTipCategories } from "../api";
import { Nav } from "../components/Nav";
import { PremiumBadge } from "../components/PremiumBadge";
import { usePremiumStatus } from "../lib/premium";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";
import { useT } from "../i18n/I18nContext";
import { isDevInstance } from "../lib/devInstance";

// Shared target height for every nav card on this page (Start Workout, Plan
// Builder, Activities, Library) — all go through the same NavCard component
// below so they're guaranteed identical size and text alignment instead of
// each one rolling its own layout. Splits management lives inside Start
// Workout's "From a split" section now, not as its own card here.
const HUB_CARD_HEIGHT = 116;

// An exact "1345 exercises" reads as overwhelming on first open — rounding
// down to the nearest thousand (with a "+") keeps the number reassuring
// ("there's plenty") instead of intimidating, without lying about scale.
function formatLibraryCount(n: number): string {
  if (n < 1000) return String(n);
  return `${Math.floor(n / 1000) * 1000}+`;
}

// The new Workout tab landing screen — big nav cards instead of the old
// single scrolling page with everything inline. Ported from the design
// handoff's `rt.workout` (Gym Tracker App.dc.html ~L88-109).
export default function WorkoutHub() {
  const navigate = useNavigate();
  const hasFloatingBar = useActiveWorkoutBar();
  const { t } = useT();
  const { isPremium, premiumTrack } = usePremiumStatus();
  const [counts, setCounts] = useState({ activities: 0, library: 0, stretches: 0, tips: 0 });

  useEffect(() => {
    Promise.all([getActivities(), getExercises(), getExercises({ muscleGroup: "stretches" }), getTipCategories()])
      .then(([activities, exercises, stretches, tipCategories]) => {
        // `exercises` (no filter) includes the stretches-tagged rows too —
        // subtract them so the Library card's count reflects what its own
        // tile grid actually shows, not an inflated total that includes a
        // section Library no longer displays.
        setCounts({
          activities: activities.length,
          library: exercises.length - stretches.length,
          stretches: stretches.length,
          tips: tipCategories.reduce((sum, c) => sum + c.tipCount, 0),
        });
      })
      .catch(() => {});
  }, []);

  return (
    <div className={`min-h-screen ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto`} style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <Nav />
      <div className="sticky top-0 z-20 flex items-center px-4 pt-[18px] pb-3 min-h-11 mb-2" style={{ background: "var(--color-bg)" }}>
        <div className="text-[32px] font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          {t("workout.title")}
        </div>
      </div>

      <div className="flex-1 px-4 flex flex-col gap-2.5">
        <NavCard
          onClick={() => navigate("/workout/start")}
          icon={<Play size={20} weight="bold" color="#0a0a0a" />}
          circle={<Play size={28} weight="fill" color="var(--neon)" style={{ marginLeft: 2 }} />}
          title={t("workout.startWorkout")}
          sub={t("workout.startWorkoutDesc")}
          variant="neon"
          delay="0s"
        />

        {/* One card regardless of track — Plan Builder itself (PlanBuilder.tsx)
            shows both the Powerlifting and Bodybuilding banners side by
            side, each locked/empty/live depending on this account's
            premiumTrack and whether a plan's actually been built yet. */}
        {isPremium && (
          <NavCard
            onClick={() => navigate("/workout/plans")}
            icon={<MagicWand size={20} weight="bold" color="#0a0a0a" />}
            circle={<MagicWand size={30} weight="fill" color="var(--neon)" />}
            title={<span className="flex items-center gap-1.5">Plan Builder <PremiumBadge compact /></span>}
            sub={premiumTrack === "both" ? "Powerlifting & Bodybuilding" : premiumTrack === "bodybuilding" ? "Bodybuilding coaching" : "Powerlifting split"}
            variant="premium"
            delay="0.04s"
          />
        )}

        <NavCard
          onClick={() => navigate("/workout/activities")}
          icon={<PersonSimpleRun size={20} color="var(--color-accent)" />}
          circle={<PersonSimpleRun size={30} weight="duotone" color="var(--color-accent)" />}
          title={t("workout.activities")}
          sub={`${counts.activities} ${t("workout.activitiesTypes")}`}
          count={counts.activities}
          delay="0.08s"
        />
        <NavCard
          onClick={() => navigate("/workout/library")}
          icon={<Books size={20} color="var(--color-accent)" />}
          circle={<Barbell size={30} weight="duotone" color="var(--color-accent)" />}
          title={t("workout.library")}
          sub={`${formatLibraryCount(counts.library)} ${t("workout.libraryExercises")}`}
          count={counts.library}
          countLabel={formatLibraryCount(counts.library)}
          delay="0.16s"
        />
        <NavCard
          onClick={() => navigate("/tips")}
          icon={<Lightbulb size={20} color="var(--color-accent)" />}
          circle={<Lightbulb size={30} weight="duotone" color="var(--color-accent)" />}
          title="Tips"
          sub={`${counts.tips} tips to browse`}
          count={counts.tips}
          delay="0.2s"
        />
        {isDevInstance() && (
          <NavCard
            onClick={() => navigate("/workout/stretches")}
            icon={<Wind size={20} color="var(--color-accent)" />}
            circle={<Wind size={30} weight="duotone" color="var(--color-accent)" />}
            title="Stretches"
            sub={`${counts.stretches} warm-ups & stretches`}
            count={counts.stretches}
            delay="0.24s"
          />
        )}
      </div>

    </div>
  );
}

// Every card on this page shares this exact shape: a small flat icon above
// the title/subtitle on the left (bottom-anchored via justify-between), and
// a bigger duotone version of the same icon in a circle on the right —
// vertically centered against that same left column, not against the page.
// Before this, Start Workout and Smart Plan each had their own one-off
// layout, which is why their text never lined up with the other three boxes
// (or, for Start Workout, with its own play button).
function NavCard({
  onClick,
  icon,
  circle,
  title,
  sub,
  count,
  countLabel,
  delay,
  variant = "surface",
}: {
  onClick: () => void;
  icon: React.ReactNode;
  circle: React.ReactNode;
  title: React.ReactNode;
  sub: string;
  count?: number;
  // Overrides what's shown in the badge (still gated on count/countLabel
  // being present) — the library's real exercise count (1000+) reads as
  // scary in a plain numeric badge; this shows a rounded "1000+" instead
  // while `sub` below can still say the precise count in words.
  countLabel?: string;
  delay: string;
  variant?: "surface" | "neon" | "premium";
}) {
  const isNeon = variant === "neon";
  // "Premium" gets its own treatment, not just a flat fill — a diagonal
  // neon->accent gradient, so the one card gating a paid feature is the one
  // that visually invites a tap instead of blending in with the plain
  // surface cards around it.
  const isPremium = variant === "premium";
  const isHighlighted = isNeon || isPremium;
  return (
    <button
      onClick={onClick}
      className="grid items-stretch gap-3 p-3.5 rounded-[24px] text-left animate-gt-rise transition-transform"
      style={{
        minHeight: HUB_CARD_HEIGHT,
        gridTemplateColumns: "minmax(0,1fr) minmax(0,110px)",
        border: isHighlighted ? "none" : "1px solid var(--color-neutral-800)",
        background: isPremium ? "linear-gradient(135deg, var(--neon) 0%, var(--color-accent) 100%)" : isNeon ? "var(--neon)" : "var(--color-surface)",
        color: isHighlighted ? "#0a0a0a" : "var(--color-text)",
        animationDelay: delay,
      }}
    >
      <span className="flex flex-col justify-between gap-3">
        {icon}
        <span className="flex flex-col gap-0.5">
          <span className="text-lg font-semibold leading-tight">{title}</span>
          <span className="text-xs" style={{ color: isHighlighted ? "rgba(10,10,10,0.65)" : "var(--color-neutral-400)" }}>
            {sub}
          </span>
        </span>
      </span>
      <span className="flex items-center justify-end">
        <span
          className="relative w-[72px] h-[72px] rounded-full flex items-center justify-center animate-gt-pop"
          style={{
            background: isHighlighted ? "#0a0a0a" : "var(--color-neutral-900)",
            border: isHighlighted ? "none" : "1px solid var(--color-neutral-800)",
          }}
        >
          {circle}
          {(count != null || countLabel) && (
            <span
              className="absolute top-0 -right-1 min-w-[24px] h-[24px] px-1.5 rounded-full text-xs font-bold flex items-center justify-center"
              style={{ background: "var(--neon)", color: "#0a0a0a", boxShadow: "0 0 0 4px var(--color-surface)" }}
            >
              {countLabel ?? count}
            </span>
          )}
        </span>
      </span>
    </button>
  );
}
