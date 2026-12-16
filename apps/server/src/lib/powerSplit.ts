// Server-side glue for the 4-Day Powerlifting Split — "store inputs, derive
// outputs" means a PowerSplitBlock row has no `weeks` column at all. Every
// read recomputes them from the stored plates/maxes/overrides/extension
// count via the pure engine in packages/shared/src/powerSplit. Recomputing
// the same inputs always reproduces the same weeks (engine principle 1 and
// the "recompute is idempotent" invariant), so this is safe to call on
// every GET without a cache.
import {
  addExtensionWeek,
  applyExerciseAdditions,
  applyExerciseOrderPrefs,
  applyExerciseRemovals,
  applyOverrides,
  applyWarmupPrefs,
  applyWeekOverrides,
  Block as EngineBlock,
  BumpSettings,
  ExerciseAddition,
  ExerciseOrderPref,
  ExerciseRemoval,
  generateBlock,
  Maxes,
  Override,
  PlateSettings,
  WarmupPref,
  Week,
  WeekOverrideMap,
} from "@gym-tracker/shared";

export interface PowerSplitBlockRow {
  id: string;
  blockNumber: number;
  schemaVersion: number;
  ruleSetVersion: number;
  plates: string;
  maxes: string;
  bumps: string;
  extensionWeeksTaken: number;
  overrides: string;
  warmupPrefs: string;
  exerciseOrderPrefs: string;
  lockedWeekNumbers: string;
  weekOverrides: string;
  exerciseAdditions: string;
  exerciseRemovals: string;
  customWeeks: string | null;
  version: number;
  startedAt: Date;
  closedAt: Date | null;
}

function maxHalfForLift(maxes: Maxes) {
  return (liftId: string | null): number | null => {
    if (liftId === "squat") return maxes.squatHalf;
    if (liftId === "bench") return maxes.benchHalf;
    if (liftId === "deadlift") return maxes.deadliftHalf;
    if (liftId === "ohp") return maxes.ohpHalf;
    return null;
  };
}

export function materializeWeeks(row: PowerSplitBlockRow): Week[] {
  const plates: PlateSettings = JSON.parse(row.plates);
  const maxes: Maxes = JSON.parse(row.maxes);
  const overrides: Override[] = JSON.parse(row.overrides);
  const lockedWeekNumbers: number[] = JSON.parse(row.lockedWeekNumbers);

  // A hand-authored block (content the rule engine's one fixed template
  // can't represent — custom day structure per week, no deload, exercises
  // moved between days) stores its weeks directly instead of being
  // generated. Overrides/warmupPrefs still apply below since both are
  // generic transforms over any Week[], regardless of where it came from.
  let weeks: Week[] = row.customWeeks
    ? JSON.parse(row.customWeeks)
    : generateBlock({ plates, maxes, overrides: [] }).weeks;
  if (!row.customWeeks) {
    for (let i = 0; i < row.extensionWeeksTaken; i++) {
      weeks = addExtensionWeek(weeks, { plates, maxes });
    }
  }
  weeks = weeks.map((w) => (lockedWeekNumbers.includes(w.weekNumber) ? { ...w, locked: true } : w));
  weeks = applyOverrides(weeks, overrides, maxHalfForLift(maxes));
  // Warm-ups rebuild off the post-override working weight, so this must
  // run after applyOverrides.
  const warmupPrefs: WarmupPref[] = JSON.parse(row.warmupPrefs);
  weeks = applyWarmupPrefs(weeks, warmupPrefs, plates, maxes);
  // Reordering doesn't touch weights/sets, so it can run anywhere relative
  // to the two passes above — kept last since it's purely cosmetic.
  const exerciseOrderPrefs: ExerciseOrderPref[] = JSON.parse(row.exerciseOrderPrefs);
  weeks = applyExerciseOrderPrefs(weeks, exerciseOrderPrefs);
  // Hand-added/removed exercises carry forward from fromWeek onward — run
  // before weekOverrides so a week's own single-week snapshot (below) still
  // has final say for that one week.
  const exerciseAdditions: ExerciseAddition[] = JSON.parse(row.exerciseAdditions);
  weeks = applyExerciseAdditions(weeks, exerciseAdditions);
  const exerciseRemovals: ExerciseRemoval[] = JSON.parse(row.exerciseRemovals);
  weeks = applyExerciseRemovals(weeks, exerciseRemovals);
  // Hand-edited (weekNumber, dayId) snapshots — authoritative over whatever
  // every pass above produced for that day's numbers/sets.
  const weekOverrides: WeekOverrideMap = JSON.parse(row.weekOverrides);
  weeks = applyWeekOverrides(weeks, weekOverrides, maxes);
  // Re-apply after weekOverrides too: an unrelated single-week snapshot on
  // this exact (week, day) — e.g. moving a different exercise — predates
  // and otherwise fully replaces this day's exercise list, silently
  // swallowing a later forward-propagated addition/removal. Exercise
  // *membership* must win even over an existing override; only the
  // numeric/set edits captured in that override stay single-week.
  weeks = applyExerciseAdditions(weeks, exerciseAdditions);
  weeks = applyExerciseRemovals(weeks, exerciseRemovals);
  return weeks;
}

export function parsePlates(row: PowerSplitBlockRow): PlateSettings {
  return JSON.parse(row.plates);
}
export function parseMaxes(row: PowerSplitBlockRow): Maxes {
  return JSON.parse(row.maxes);
}
export function parseBumps(row: PowerSplitBlockRow): BumpSettings {
  return JSON.parse(row.bumps);
}
export function parseOverrides(row: PowerSplitBlockRow): Override[] {
  return JSON.parse(row.overrides);
}
export function parseWarmupPrefs(row: PowerSplitBlockRow): WarmupPref[] {
  return JSON.parse(row.warmupPrefs);
}
export function parseExerciseOrderPrefs(row: PowerSplitBlockRow): ExerciseOrderPref[] {
  return JSON.parse(row.exerciseOrderPrefs);
}
export function parseLockedWeeks(row: PowerSplitBlockRow): number[] {
  return JSON.parse(row.lockedWeekNumbers);
}
export function parseWeekOverrides(row: PowerSplitBlockRow): WeekOverrideMap {
  return JSON.parse(row.weekOverrides);
}
export function parseExerciseAdditions(row: PowerSplitBlockRow): ExerciseAddition[] {
  return JSON.parse(row.exerciseAdditions);
}
export function parseExerciseRemovals(row: PowerSplitBlockRow): ExerciseRemoval[] {
  return JSON.parse(row.exerciseRemovals);
}

export function toClientBlock(row: PowerSplitBlockRow) {
  return {
    id: row.id,
    blockNumber: row.blockNumber,
    schemaVersion: row.schemaVersion,
    ruleSetVersion: row.ruleSetVersion,
    plates: parsePlates(row),
    maxes: parseMaxes(row),
    bumps: parseBumps(row),
    extensionWeeksTaken: row.extensionWeeksTaken,
    overrides: parseOverrides(row),
    warmupPrefs: parseWarmupPrefs(row),
    exerciseOrderPrefs: parseExerciseOrderPrefs(row),
    lockedWeekNumbers: parseLockedWeeks(row),
    weekOverrides: parseWeekOverrides(row),
    exerciseAdditions: parseExerciseAdditions(row),
    exerciseRemovals: parseExerciseRemovals(row),
    version: row.version,
    startedAt: row.startedAt,
    closedAt: row.closedAt,
    weeks: materializeWeeks(row),
  };
}
