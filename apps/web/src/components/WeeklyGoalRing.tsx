import { useEffect, useMemo, useState } from "react";
import { Barbell, Minus, Plus } from "@phosphor-icons/react";
import { safeSetItem } from "../lib/safeStorage";
import { getUser, updateUser } from "../api";
import { useT } from "../i18n/I18nContext";
import { ChartInfoButton } from "./ChartInfo";

const STORAGE_KEY = "gym-tracker-weekly-goal";
const MIN_GOAL = 1;
// A once-a-day assumption (7) was too low for anyone training multiple
// sessions a day (athletes, two-a-days) — 7 only blocked the *target* you
// could set, not how many workouts actually got logged, but it still read
// as an artificial wall. Raised to 21 (a full 3x/day week) as a generous
// ceiling rather than removing the cap entirely, since the ring draws one
// dot per target point and an unbounded number would just smear together.
const MAX_GOAL = 21;
// Unlike the undertrained tier (relative to the user's own goal, below),
// "overtrained" is a flat threshold on purpose — someone who set a 3/week
// goal and hit 6 isn't overtraining, they just doubled their own target, so
// this stays its own fixed number instead of scaling off `target`.
const OVERTRAINED_THRESHOLD = 6;
// The ring itself goes red a notch above that, at 7+ — a flat absolute
// count like the joke threshold, not relative to the user's own goal.
const RING_DANGER_THRESHOLD = 7;

function getStoredGoal(): number {
  const raw = Number(localStorage.getItem(STORAGE_KEY));
  return raw >= MIN_GOAL && raw <= MAX_GOAL ? raw : 4;
}

// Lighthearted callouts for the three "worth a comment" tiers — over 5 in a
// week, something but well under half the goal, or nothing at all. Picked
// randomly per mount so they don't go stale after a few visits; deliberately
// not routed through i18n (jokes don't translate well 1:1 and this is a
// purely cosmetic aside, not core UI text).
const OVERTRAINED_MESSAGES = [
  "Go easy, champ. Even the dumbbells need a nap.",
  "Who hurt you? That many workouts is not therapy.",
  "Okay Goggins, maybe sit one out tomorrow.",
  "This isn't a cult. Rest is allowed.",
  "Your muscles just filed a complaint.",
];
const UNDERTRAINED_MESSAGES = [
  "The gym misses you. It's getting awkward.",
  "Your gym shoes filed a missing person report.",
  "Motivation is temporary. So is this excuse, hopefully.",
  "Baby steps. Take a few more of them.",
  "Your goal is lonely. Visit it sometime.",
];
const NO_TRAINING_MESSAGES = [
  "Zero workouts. The couch sends its regards.",
  "Even your resting heart rate is judging you.",
  "This week's workout: scrolling. Great cardio for the thumbs.",
  "Your gym bag has achieved full dust coverage.",
  "Plot twist: you actually have to go.",
];

function pickRandom(pool: string[]): string {
  return pool[Math.floor(Math.random() * pool.length)];
}

// A weekly workout-count target. Server-persisted on User.weeklyGoal (not
// localStorage-only — that silently diverged per device/browser, so a target
// set on one device looked like it "reset" on another), with localStorage
// kept only as an instant-paint cache so the ring doesn't flash the default
// before the user fetch resolves. Ported from the design handoff's "Weekly
// goal" ring (Gym Tracker App.dc.html ~L472-483).
export function WeeklyGoalRing({
  doneThisWeek,
  infoDescription,
  rangeAverage,
}: {
  doneThisWeek: number;
  infoDescription?: string;
  // When set (a date range is active elsewhere on the page), the ring shows
  // this average workouts/week figure instead of the actual this-week count,
  // and the target +/- buttons lock — a custom range has no single "this
  // week" to compare the goal against, so editing the goal here would be
  // editing a number that isn't currently being measured against anything.
  rangeAverage?: number | null;
}) {
  const { t } = useT();
  const [target, setTarget] = useState(getStoredGoal);
  const inRangeMode = rangeAverage != null;
  const displayValue = inRangeMode ? rangeAverage : doneThisWeek;

  // Reconcile against the server once it resolves — the cached/localStorage
  // value above is only for the first paint, not the source of truth.
  useEffect(() => {
    getUser()
      .then((u) => {
        setTarget(u.weeklyGoal);
        safeSetItem(STORAGE_KEY, String(u.weeklyGoal));
      })
      .catch(() => {});
  }, []);

  function setGoal(next: number) {
    if (inRangeMode) return;
    const clamped = Math.max(MIN_GOAL, Math.min(MAX_GOAL, next));
    setTarget(clamped);
    safeSetItem(STORAGE_KEY, String(clamped));
    updateUser({ weeklyGoal: clamped }).catch(() => {});
  }

  const pct = Math.min(1, displayValue / target);
  const circumference = 100; // pathLength="100" on the circle
  const offset = circumference * (1 - pct);
  const met = displayValue >= target;
  // Going past target gets its own amber "bonus tier" instead of the same
  // teal as exactly meeting it — still a positive color (not red/danger),
  // just visually distinct so overachieving a week actually reads as extra.
  const exceeded = displayValue > target;
  // 7+ actual sessions this week overrides the amber "exceeded" tier with
  // red, regardless of target — doesn't apply in range-average mode, same
  // reasoning as the joke tiers below (an averaged figure isn't "this week").
  const dangerZone = !inRangeMode && doneThisWeek >= RING_DANGER_THRESHOLD;
  const ringColor = dangerZone ? "var(--danger)" : exceeded ? "#e8b84b" : "var(--color-accent)";

  // Only makes sense against an actual single week, not a date-range average
  // — "overtrained"/"0 this week" don't mean anything once displayValue is
  // an avg/week figure across a custom range.
  const funnyTier = inRangeMode
    ? null
    : doneThisWeek >= OVERTRAINED_THRESHOLD
      ? "overtrained"
      : doneThisWeek === 0
        ? "none"
        : doneThisWeek < target * 0.5
          ? "under"
          : null;
  const funnyMessage = useMemo(() => {
    if (funnyTier === "overtrained") return pickRandom(OVERTRAINED_MESSAGES);
    if (funnyTier === "none") return pickRandom(NO_TRAINING_MESSAGES);
    if (funnyTier === "under") return pickRandom(UNDERTRAINED_MESSAGES);
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [funnyTier]);

  return (
    <div className="h-full rounded-[24px] p-3.5 pb-3 flex flex-col items-center justify-between gap-2.5" style={{ background: "var(--color-surface)" }}>
      <div className="self-stretch flex items-center justify-between gap-1.5">
        <span className="flex items-center gap-1 shrink-0">
          <span className="text-[13px] font-semibold whitespace-nowrap">{t("home.ringTitle")}</span>
          {infoDescription && <ChartInfoButton title={t("home.ringTitle")} description={infoDescription} />}
        </span>
        <span
          className="text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap"
          style={{
            background: exceeded ? "color-mix(in oklab, #e8b84b 22%, var(--color-neutral-900))" : met ? "var(--color-accent-900)" : "var(--color-neutral-900)",
            color: exceeded ? "#e8b84b" : met ? "var(--color-accent-200)" : "var(--color-neutral-400)",
          }}
        >
          {exceeded
            ? t("home.ringGoalExceeded")
            : met
              ? t("home.ringGoalMet")
              : inRangeMode
                ? t("home.ringBelowGoal")
                : `${target - doneThisWeek} ${t("home.ringToGo")}`}
        </span>
      </div>
      {funnyMessage && (
        <div
          className="self-stretch text-center text-[11px] italic leading-snug px-1 animate-gt-fade"
          style={{ color: funnyTier === "overtrained" ? "var(--danger)" : "var(--color-neutral-400)" }}
        >
          {funnyMessage}
        </div>
      )}
      <div className="relative w-full max-w-[156px]" style={{ aspectRatio: "1" }}>
        <svg viewBox="0 0 120 120" className="absolute inset-0 w-full h-full" style={{ transform: "rotate(-90deg)", overflow: "visible" }}>
          <circle cx="60" cy="60" r="54" style={{ fill: "none", stroke: "var(--color-neutral-800)", strokeWidth: 9 }} />
          <circle
            cx="60"
            cy="60"
            r="54"
            pathLength={100}
            strokeDasharray={100}
            strokeDashoffset={offset}
            strokeLinecap="round"
            className="animate-gt-ring"
            style={{ fill: "none", stroke: ringColor, strokeWidth: 9, transition: "stroke-dashoffset .5s, stroke .3s" }}
          />
          {Array.from({ length: target }, (_, i) => {
            const angle = (i / target) * Math.PI * 2;
            return (
              <circle
                key={i}
                cx={(60 + 54 * Math.cos(angle)).toFixed(2)}
                cy={(60 + 54 * Math.sin(angle)).toFixed(2)}
                r="4.5"
                className="animate-gt-fade"
                style={{
                  fill: i < Math.round(displayValue) ? ringColor : "var(--color-surface)",
                  stroke: ringColor,
                  strokeWidth: 1.5,
                  animationDelay: `${0.4 + i * 0.08}s`,
                }}
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <Barbell size={16} weight="fill" color={ringColor} className="animate-gt-pop" style={{ animationDelay: ".2s" }} />
          <span className="text-[38px] font-semibold leading-none animate-gt-rise" style={{ fontFamily: "var(--font-display)", animationDelay: ".15s" }}>
            {inRangeMode ? displayValue.toFixed(1) : displayValue}
          </span>
          <span className="text-[11px] text-center" style={{ color: "var(--color-neutral-400)" }}>
            {inRangeMode ? t("home.ringAvgPerWeek") : `${t("home.ringOfWeek")} ${target} ${t("home.ringThisWeek")}`}
          </span>
        </div>
      </div>
      <div className="flex items-center gap-1.5">
        <button
          onClick={() => setGoal(target - 1)}
          disabled={inRangeMode || target <= MIN_GOAL}
          aria-label={t("home.ringLowerGoal")}
          className="w-8 h-8 rounded-full flex items-center justify-center disabled:opacity-30"
          style={{ background: "var(--color-neutral-900)", color: "var(--color-text)" }}
        >
          <Minus size={13} weight="bold" />
        </button>
        <span className="min-w-[62px] text-center text-xs" style={{ color: "var(--color-neutral-300)" }}>
          {target} {t("home.ringPerWeek")}
        </span>
        <button
          onClick={() => setGoal(target + 1)}
          disabled={inRangeMode || target >= MAX_GOAL}
          aria-label={t("home.ringRaiseGoal")}
          className="w-8 h-8 rounded-full flex items-center justify-center disabled:opacity-30"
          style={{ background: "var(--color-neutral-900)", color: "var(--color-text)" }}
        >
          <Plus size={13} weight="bold" />
        </button>
      </div>
    </div>
  );
}
