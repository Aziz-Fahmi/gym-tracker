import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { createPortal } from "react-dom";
import { Barbell, Books, Play, PersonSimpleRun, MagicWand, CaretRight, Lightning, Target, Lock } from "@phosphor-icons/react";
import { getActivities, getExercises, getUser } from "../api";
import { Nav } from "../components/Nav";
import { PremiumBadge } from "../components/PremiumBadge";
import { usePremiumStatus } from "../lib/premium";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";
import { useT } from "../i18n/I18nContext";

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
  const { isPremium } = usePremiumStatus();
  const [counts, setCounts] = useState({ activities: 0, library: 0 });
  const [showPlanSheet, setShowPlanSheet] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    Promise.all([getActivities(), getExercises()])
      .then(([activities, exercises]) => {
        setCounts({ activities: activities.length, library: exercises.length });
      })
      .catch(() => {});
    getUser()
      .then((u) => setIsAdmin(u.isAdmin))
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

        {isPremium && (
          <NavCard
            onClick={() => setShowPlanSheet(true)}
            icon={<MagicWand size={20} weight="bold" color="#0a0a0a" />}
            circle={<MagicWand size={30} weight="fill" color="var(--neon)" />}
            title={<span className="flex items-center gap-1.5">Plan Builder <PremiumBadge compact /></span>}
            sub="Quick plan or full block"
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
      </div>

      {showPlanSheet && (
        <PlanChoiceSheet
          onClose={() => setShowPlanSheet(false)}
          onQuickPlan={() => navigate("/workout/generate")}
          onFullBlock={() => navigate("/workout/block")}
          onPowerSplit={() => navigate("/workout/power-split")}
          fullBlockUnlocked={isAdmin}
        />
      )}
    </div>
  );
}

// Opened by tapping the "Plan Builder" card above — one sub-choice between
// the two premium generators instead of two separate hub cards competing
// for attention: Quick Plan (ProgramGenerator, one routine from a short
// wizard) vs Full Block (BlockBuilder, a multi-week %TM periodized block).
function PlanChoiceSheet({
  onClose,
  onQuickPlan,
  onFullBlock,
  onPowerSplit,
  fullBlockUnlocked,
}: {
  onClose: () => void;
  onQuickPlan: () => void;
  onFullBlock: () => void;
  onPowerSplit: () => void;
  // Still "coming soon — being reworked" for regular users; admin can use it
  // as-is while the UX/copy pass is pending (2026-10-30).
  fullBlockUnlocked: boolean;
}) {
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end animate-gt-fade" style={{ background: "rgba(0,0,0,.6)" }} onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg mx-auto flex flex-col gap-2 p-4 animate-gt-sheet"
        style={{ background: "var(--color-surface)", borderRadius: "24px 24px 0 0", paddingBottom: "max(16px, env(safe-area-inset-bottom))" }}
      >
        <div className="w-9 h-1 rounded-full mx-auto shrink-0 mb-1" style={{ background: "var(--color-neutral-700)" }} />
        <button onClick={onQuickPlan} className="flex items-center gap-3 p-3.5 rounded-2xl text-left" style={{ background: "var(--color-neutral-900)" }}>
          <span className="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style={{ background: "var(--color-accent-900)", color: "var(--color-accent)" }}>
            <MagicWand size={18} weight="duotone" />
          </span>
          <span className="flex-1 flex flex-col gap-0.5">
            <span className="text-sm font-semibold">Quick Plan</span>
            <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
              A short wizard builds one split, matched to your recovery
            </span>
          </span>
          <CaretRight size={14} color="var(--color-neutral-600)" />
        </button>
        {/* Locked on hold pending a rework (2026-10-23) for everyone but
            admin (2026-10-30) — flow still works end to end, but the
            UX/copy needs another pass before it's exposed to regular
            users. */}
        {fullBlockUnlocked ? (
          <button onClick={onFullBlock} className="flex items-center gap-3 p-3.5 rounded-2xl text-left" style={{ background: "var(--color-neutral-900)" }}>
            <span className="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style={{ background: "var(--color-accent-900)", color: "var(--color-accent)" }}>
              <Lightning size={18} weight="duotone" />
            </span>
            <span className="flex-1 flex flex-col gap-0.5">
              <span className="text-sm font-semibold">Full Block</span>
              <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                A multi-week periodized block built off your training maxes
              </span>
            </span>
            <CaretRight size={14} color="var(--color-neutral-600)" />
          </button>
        ) : (
          <button disabled className="flex items-center gap-3 p-3.5 rounded-2xl text-left opacity-50 cursor-not-allowed" style={{ background: "var(--color-neutral-900)" }}>
            <span className="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style={{ background: "var(--color-neutral-800)", color: "var(--color-neutral-500)" }}>
              <Lightning size={18} weight="duotone" />
            </span>
            <span className="flex-1 flex flex-col gap-0.5">
              <span className="text-sm font-semibold">Full Block</span>
              <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                Coming soon — being reworked
              </span>
            </span>
            <Lock size={14} color="var(--color-neutral-600)" />
          </button>
        )}
        <button onClick={onPowerSplit} className="flex items-center gap-3 p-3.5 rounded-2xl text-left" style={{ background: "var(--color-neutral-900)" }}>
          <span className="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style={{ background: "var(--color-accent-900)", color: "var(--color-accent)" }}>
            <Target size={18} weight="duotone" />
          </span>
          <span className="flex-1 flex flex-col gap-0.5">
            <span className="text-sm font-semibold">Powerlifting Split</span>
            <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
              Bench/squat, paused bench/deadlift, bench/OHP/squat, close-grip/deadlift
            </span>
          </span>
          <CaretRight size={14} color="var(--color-neutral-600)" />
        </button>
      </div>
    </div>,
    document.body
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
