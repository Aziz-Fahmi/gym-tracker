// Domain model for the 4-Day Powerlifting Split generator.
//
// Everything weight-shaped is stored in integer half-kg units (see units.ts)
// so the engine is pure, deterministic and float-drift-free. A `Block` is the
// only thing persisted — every set of every week is *derived* from it by
// `generateBlock`/`addExtensionWeek` (engineering principle 1: store inputs,
// derive outputs).

export type LiftId = "squat" | "bench" | "deadlift" | "ohp";

export type DayId = 1 | 2 | 3 | 4;

// Every percentage-based line in the program gets a stable id so overrides,
// extension-week stepping and the UI can all refer to "this exact line"
// without re-deriving it from day+lift+week each time.
export type LineId =
  | "d1_squat_work" // Day 1 squat, 5s day: work (wk1-2) / top+backoff (wk3-4)
  | "d1_bench_work" // Day 1 bench, 5s day
  | "d1_incline_bench" // Day 1 incline bench — constant line
  | "d2_paused_bench" // Day 2 paused bench — constant line
  | "d2_deadlift_work" // Day 2 deadlift, 5s day
  | "d3_squat_top" // Day 3 squat, 3s day
  | "d3_bench_top" // Day 3 bench, 3s day
  | "d3_ohp" // Day 3 OHP ramp/top
  | "d4_deadlift_top" // Day 4 deadlift, 3s day
  | "d4_close_grip_bench"; // Day 4 close-grip bench — constant line

// A line can be "constant" (paused bench, close-grip bench, incline bench —
// step 0 in extension weeks, always tracks the current max) or "progressive"
// (every other main line — steps up each wave/extension week).
export type LineKind = "progressive" | "constant";

export type SetGroupKey = "work" | "top" | "backoff" | "ramp1" | "ramp2" | "single";

export interface PlateSettings {
  unit: "kg" | "lb";
  barWeightHalf: number; // half-kg units
  smallestPlateHalf: number; // half-kg units — barbellIncrementHalf = 2 * this
  dumbbellStepHalf: number;
  cableStepHalf: number;
}

export function barbellIncrementHalf(plates: PlateSettings): number {
  // smallestPlateHalf may be fractional (e.g. 1.25kg -> 2.5 half-units) since
  // plates aren't always on the 0.5kg grid themselves — only round after
  // doubling, once it's guaranteed to land back on the grid.
  return Math.round(plates.smallestPlateHalf * 2);
}

export function isCoarsePlates(plates: PlateSettings): boolean {
  // "increment above 2.5 kg" -> above 5 half-kg units.
  return barbellIncrementHalf(plates) > 5;
}

export interface Maxes {
  benchHalf: number;
  squatHalf: number;
  deadliftHalf: number;
  ohpHalf: number;
}

export interface BumpSetting {
  minHalf: number;
  maxHalf: number;
}

export interface BumpSettings {
  bench: BumpSetting;
  squat: BumpSetting;
  deadlift: BumpSetting;
  ohp: BumpSetting;
}

export const DEFAULT_BUMPS: BumpSettings = {
  bench: { minHalf: 5, maxHalf: 10 }, // 2.5 / 5 kg
  squat: { minHalf: 10, maxHalf: 20 }, // 5 / 10 kg
  deadlift: { minHalf: 10, maxHalf: 20 }, // 5 / 10 kg
  ohp: { minHalf: 2, maxHalf: 5 }, // 1 / 2.5 kg
};

export interface SetGroup {
  key: SetGroupKey;
  sets: number;
  reps: number; // lower bound for rep ranges / AMRAP minimum
  repRangeMax?: number; // present for rep-range accessories
  weightHalf: number;
  targetPercent: number | null; // null for non-percentage lines (accessories)
  actualPercent: number | null;
  prescribedRir: number | null; // null for warm-ups
  estimatedRir: number | null;
  isAmrap?: boolean;
  isWarmup?: boolean;
  isDropset?: boolean;
  calcChain: string; // "74% × 95 = 70.3 → rounded to 70.0 kg", etc.
  flatNote?: string; // "same weight as last week, RIR lowered"
  staggeredNote?: string; // "staggered, moves next week"
  overrideApplied?: boolean;
}

export interface ExerciseBlock {
  exerciseName: string; // must match the exercise library exactly
  note?: string; // execution instruction that doesn't change the library exercise, e.g. "close grip", "2-second pause on the chest"
  dayId: DayId;
  lineId: LineId | null; // null for accessories (no cross-week stepping id needed beyond exerciseName)
  isMainLift: boolean;
  liftId: LiftId | null;
  groups: SetGroup[]; // warm-up group(s) first, then working groups, in session order
  // Explicit "Main" | "Accessory" | "Bodybuilding" override for the display
  // grouping/color a lifter picks when hand-adding a row in the Weekly
  // sheet view editor — unset for every exercise the engine generates
  // (those derive their role from lineId/exerciseName, see
  // lib/powerSplitDisplay.ts's roleForExercise, which checks this first).
  displayRole?: "Main" | "Accessory" | "Bodybuilding";
}

export type WeekType = "wave" | "extension" | "deload";

export interface Week {
  weekNumber: number; // 1-based, contiguous within the block (1..4 are wave, 5+ are extension, last is deload)
  type: WeekType;
  locked: boolean; // true once any set has been logged
  days: Record<DayId, ExerciseBlock[]>;
}

export interface Override {
  id: string;
  exerciseName: string;
  lineId: LineId | null;
  setGroup: SetGroupKey | "all groups";
  fromWeek: number;
  deltaHalf: number;
  // Reps (or seconds, for timed bodyweight accessories — same SetLog.reps
  // field every other timed set in the app reuses) delta, for exercises
  // whose week-to-week progression is a rep/duration count instead of a
  // load — Hanging Leg Hip Raise, Weighted Front Plank. Optional/omitted
  // for every weight-based line, which has always used deltaHalf alone.
  repsDelta?: number;
  scope: "week" | "week-and-following" | "whole-block";
  includeDeload?: boolean;
  createdAt: string;
}

// A lifter's own saved warm-up habit for one exercise (main lift or
// accessory) — e.g. "I always do 4 warm-up sets, not the default 2" —
// learned from a live workout instead of configured up front. `sets`
// replaces the engine's default warm-up count for this exercise from
// `fromWeek` onward; weights stay auto-calculated by the usual 45%-70% ramp
// (see warmupPercents) for a main lift, or half the working weight for an
// accessory (same convention the engine already uses for its single
// default warm-up) — unless `fixedWeightHalf` is set, which pins every
// warm-up set on that exercise to one literal weight every week instead of
// scaling off that week's working weight. Only honored for accessories
// (applyWarmupPrefs ignores it on a main lift) — a main lift's warm-up is
// meant to scale with its training-max-driven working weight, so a frozen
// weight there would silently stop making sense the moment the max changes.
// Scoped to one block (new blocks seed their own from the previous block's,
// same as Override) rather than the user, so it never changes how a past
// block derived.
export interface WarmupPref {
  id: string;
  exerciseName: string;
  sets: number; // 0..6
  fixedWeightHalf?: number | null;
  fromWeek: number;
  createdAt: string;
}

// A lifter's own saved exercise order for one day — e.g. they moved
// Deadlift after Dumbbell Bench Press mid-workout, and want that order to
// stick for next time, instead of the plan quietly reverting to the
// generated/authored order. Only reorders — it never adds or removes an
// exercise from the day. Same block/fromWeek/locked-week scoping as
// WarmupPref and Override.
export interface ExerciseOrderPref {
  id: string;
  dayId: DayId;
  order: string[]; // exerciseName[], desired order; exercises not listed keep their relative order and sort last
  fromWeek: number;
  createdAt: string;
}

// A hand-added exercise that should keep existing from `fromWeek` onward —
// unlike `weekOverrides` (one (week, day) snapshot, never propagates), this
// is how "I added Leg Press on week 4, keep it on week 5+ too" works: it's
// appended to every week >= fromWeek that doesn't already have an exercise
// of that name on that day, applied as a post-pass *before* weekOverrides
// so a week's own single-week snapshot still wins if one exists.
export interface ExerciseAddition {
  id: string;
  dayId: DayId;
  exercise: ExerciseBlock;
  fromWeek: number;
  createdAt: string;
  // Name of the exercise it was placed directly after when added (null if it
  // was the first row on that day) — lets a later week that inherits this
  // addition insert it at the same relative spot instead of always
  // tacking it onto the end. Falls back to appending if that anchor
  // exercise isn't present on the inheriting week's day.
  insertAfter?: string | null;
}

// Mirror of ExerciseAddition for deletions — removes any exercise matching
// `exerciseName` from every week >= fromWeek. Matched by name only (not
// lineId), same as NAMED_ACCESSORIES-style matching elsewhere, since a
// hand-removed exercise has no stable id of its own.
export interface ExerciseRemoval {
  id: string;
  dayId: DayId;
  exerciseName: string;
  fromWeek: number;
  createdAt: string;
}

export interface BlockInputs {
  schemaVersion: 1;
  ruleSetVersion: 1;
  plates: PlateSettings;
  maxes: Maxes;
  bumps: BumpSettings;
  extensionWeeksTaken: number; // how many times "Add week" was pressed
  overrides: Override[];
  // Optional — absent on blocks created before this feature existed, and
  // not consumed by `generateBlock` itself (applied as a post-pass by the
  // server, see apps/server/src/lib/powerSplit.ts).
  warmupPrefs?: WarmupPref[];
  // Optional — same as warmupPrefs above (absent on blocks created before
  // this feature existed, applied as a post-pass by the server).
  exerciseOrderPrefs?: ExerciseOrderPref[];
  // Optional — same as warmupPrefs/exerciseOrderPrefs above.
  exerciseAdditions?: ExerciseAddition[];
  exerciseRemovals?: ExerciseRemoval[];
  version: number; // incrementing, for optimistic-concurrency writes
}

export interface Block extends BlockInputs {
  id: string;
  blockNumber: number;
  startedAt: string;
  closedAt?: string;
  weeks: Week[];
}
