import { useEffect, useState } from "react";
import { PsDayId, PsExerciseBlock, PsLineId } from "../api";
import { safeSetItem } from "./safeStorage";

export type SplitRole = "Main" | "Top" | "PracticeBench" | "Accessory" | "Bodybuilding";

export const RIR_COLOR = { green: "var(--neon)", amber: "#e8b84b", red: "var(--danger)" } as const;

// Every barbell line the engine actually generates (see engine.ts's
// `dayExercise` calls / the PsLineId union) mapped to its display role.
// Bench shows up 4 different ways across the week — Day 1's main work set,
// Day 1's incline bench, Day 2's paused bench, Day 3's top set, and Day 4's
// close-grip bench — so role can't be derived from (lift, day) alone the
// way squat/deadlift/OHP can; it has to come from the specific line.
// Note: Incline Bench (d1_incline_bench) is intentionally absent here —
// it's treated as an Accessory, not a line, so it falls through to the
// NAMED_ACCESSORIES check below instead of getting its own chip.
export const LINE_META: Record<string, { label: string; role: SplitRole }> = {
  d1_squat_work: { label: "Squat", role: "Main" },
  d1_bench_work: { label: "Bench", role: "Main" },
  d2_deadlift_work: { label: "Deadlift", role: "Main" },
  d2_paused_bench: { label: "Paused Bench", role: "PracticeBench" },
  d3_squat_top: { label: "Squat", role: "Top" },
  d3_bench_top: { label: "Bench", role: "Top" },
  d4_deadlift_top: { label: "Deadlift", role: "Top" },
  d4_close_grip_bench: { label: "Close-Grip Bench", role: "PracticeBench" },
};
export const DAY_LINE_ORDER: Record<PsDayId, PsLineId[]> = {
  1: ["d1_squat_work", "d1_bench_work"],
  2: ["d2_deadlift_work", "d2_paused_bench"],
  3: ["d3_squat_top", "d3_bench_top"],
  4: ["d4_deadlift_top", "d4_close_grip_bench"],
};

// The engine's accessory exercises all carry `liftId: null` (see
// accessories.ts) — it never records which main lift they support. These
// are the ones that clearly do, by name, confirmed against this block's
// fixed exercise list; everything else liftId-less falls to Bodybuilding.
export const NAMED_ACCESSORIES = new Set([
  "Lever Leg Extension",
  "Barbell Incline Bench Press",
  "Dumbbell Bench Press",
  "Weighted Tricep Dips",
  "Lever Chest Press",
  "Dumbbell One Arm Bent-Over Row",
  // OHP is no longer a tracked main lift (see LINE_META/DAY_LINE_ORDER) —
  // it's a normal accessory now, same as the rest of this list.
  "Barbell Standing Wide Military Press",
]);

export function roleForExercise(ex: PsExerciseBlock): SplitRole {
  if (ex.displayRole) return ex.displayRole;
  if (ex.lineId && LINE_META[ex.lineId]) return LINE_META[ex.lineId].role;
  if (NAMED_ACCESSORIES.has(ex.exerciseName)) return "Accessory";
  return "Bodybuilding";
}

// Reused everywhere a role needs a color — the Sheet's Current Split
// reference, its day tables, and Day view's exercise cards all tint by the
// same role, so the color means the same thing in every view.
export const SPLIT_ROLE_STYLE: Record<SplitRole, { background: string; color: string }> = {
  Main: { background: "var(--neon)", color: "#0a0a0a" },
  Top: { background: "#e8b84b", color: "#0a0a0a" },
  PracticeBench: { background: "#5b9bf7", color: "#0a0a0a" },
  Accessory: { background: "var(--color-neutral-700)", color: "var(--color-text)" },
  Bodybuilding: { background: "#a78bfa", color: "#0a0a0a" },
};
export const ROLE_BADGE_LABEL: Record<SplitRole, string> = {
  Main: "Main",
  Top: "Top",
  PracticeBench: "Practice",
  Accessory: "Access.",
  Bodybuilding: "BB",
};
export const ROLE_LEGEND: { role: SplitRole; label: string }[] = [
  { role: "Main", label: "Main" },
  { role: "Top", label: "Top" },
  { role: "PracticeBench", label: "Practice Bench" },
  { role: "Accessory", label: "Accessory" },
  { role: "Bodybuilding", label: "Bodybuilding" },
];

// RIR (and so the converted RPE) can carry more than one decimal place for
// an estimate — round for display, never for the color status, which still
// reads the raw RIR.
export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

// Every display toggle across both Power Split views persists per-device
// through this, keyed by a shared storage key — so turning a filter on in
// Day view keeps it on when you switch to Sheet view, and vice versa.
export function usePersistedToggle(key: string, defaultValue: boolean): [boolean, (value: boolean | ((prev: boolean) => boolean)) => void] {
  const [value, setValue] = useState(() => {
    const stored = localStorage.getItem(key);
    return stored != null ? stored === "1" : defaultValue;
  });
  useEffect(() => {
    safeSetItem(key, value ? "1" : "0");
  }, [key, value]);
  return [value, setValue];
}

// Shared between Day view and Sheet view so the same five filters apply
// and persist identically regardless of which view set them.
export const DISPLAY_TOGGLE_KEYS = {
  hideWarmups: "gym-tracker-power-split-hide-warmups",
  hideAccessories: "gym-tracker-power-split-hide-accessories",
  hideBodybuilding: "gym-tracker-power-split-hide-bodybuilding",
  hideTM: "gym-tracker-power-split-hide-tm",
  hideRPE: "gym-tracker-power-split-hide-rpe",
} as const;

// `PsWeek.locked` is only ever true via `lockedWeekNumbers`, which nothing
// in the app currently writes to — every week reports unlocked forever, so
// "first unlocked week" can't be used as a stand-in for "the week the
// lifter is actually on". Persisting last-viewed week per block (set by
// Day/Sheet view, read by both of them plus the hub's progress indicator)
// is a real signal instead.
function currentWeekKey(blockId: string): string {
  return `gym-tracker-power-split-${blockId}-current-week`;
}
export function getPersistedWeek(blockId: string): number | null {
  const raw = localStorage.getItem(currentWeekKey(blockId));
  const n = raw != null ? Number(raw) : NaN;
  return Number.isFinite(n) ? n : null;
}
export function setPersistedWeek(blockId: string, weekNumber: number): void {
  safeSetItem(currentWeekKey(blockId), String(weekNumber));
}

// Same idea, one level deeper — which of the current week's 4 days Day
// view last had open. Lets the Hub's current-block card show "Day X of 4"
// without the hub having to fetch session completion itself.
function currentDayKey(blockId: string): string {
  return `gym-tracker-power-split-${blockId}-current-day`;
}
export function getPersistedDay(blockId: string): number | null {
  const raw = localStorage.getItem(currentDayKey(blockId));
  const n = raw != null ? Number(raw) : NaN;
  return Number.isFinite(n) ? n : null;
}
export function setPersistedDay(blockId: string, dayId: number): void {
  safeSetItem(currentDayKey(blockId), String(dayId));
}

export const DAY_FOCUS: Record<number, string> = {
  1: "Squat & Bench",
  2: "Deadlift & Paused Bench",
  3: "Squat Top Set, Bench Top Set & OHP",
  4: "Deadlift Top Set & Bench",
};

// Guards the week-complete celebration to once per block+week — without
// this, revisiting a week you already finished (e.g. to check a past
// number) would replay the confetti every time.
function weekCelebratedKey(blockId: string, weekNumber: number): string {
  return `gym-tracker-power-split-${blockId}-week-${weekNumber}-celebrated`;
}
export function hasCelebratedWeek(blockId: string, weekNumber: number): boolean {
  return localStorage.getItem(weekCelebratedKey(blockId, weekNumber)) === "1";
}
export function markWeekCelebrated(blockId: string, weekNumber: number): void {
  safeSetItem(weekCelebratedKey(blockId, weekNumber), "1");
}
