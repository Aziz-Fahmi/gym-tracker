import { useState } from "react";
import { Barbell, Minus, Plus } from "@phosphor-icons/react";
import { safeSetItem } from "../lib/safeStorage";
import { useT } from "../i18n/I18nContext";
import { ChartInfoButton } from "./ChartInfo";

const STORAGE_KEY = "gym-tracker-weekly-goal";
const MIN_GOAL = 1;
const MAX_GOAL = 7;

function getStoredGoal(): number {
  const raw = Number(localStorage.getItem(STORAGE_KEY));
  return raw >= MIN_GOAL && raw <= MAX_GOAL ? raw : 4;
}

// A weekly workout-count target, entirely client-side (not worth a DB field
// for a single-user app) — ported from the design handoff's "Weekly goal"
// ring (Gym Tracker App.dc.html ~L472-483).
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

  function setGoal(next: number) {
    if (inRangeMode) return;
    const clamped = Math.max(MIN_GOAL, Math.min(MAX_GOAL, next));
    setTarget(clamped);
    safeSetItem(STORAGE_KEY, String(clamped));
  }

  const pct = Math.min(1, displayValue / target);
  const circumference = 100; // pathLength="100" on the circle
  const offset = circumference * (1 - pct);
  const met = displayValue >= target;
  // Going past target gets its own amber "bonus tier" instead of the same
  // teal as exactly meeting it — still a positive color (not red/danger),
  // just visually distinct so overachieving a week actually reads as extra.
  const exceeded = displayValue > target;
  const ringColor = exceeded ? "#e8b84b" : "var(--color-accent)";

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
