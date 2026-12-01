// Accessory default-load tables, ported literally from the spec's per-week
// columns. Each accessory's week 1-4 sets/reps/loads are already
// progressive by design (the tables themselves show the week-to-week bump),
// so — unlike main lifts — there's no percentage math here, just literal
// data plus one shared extension-week/deload rule.
//
// Rep-range accessories (Lever Leg Extension, Dumbbell Seated Shoulder
// Press, Dumbbell One Arm Row) have a "double progression" rule in the spec
// (bump the load once every set hits the top of the range at target RIR) —
// that depends on LOGGED performance, which the pure generator has no
// access to. Weeks 1-4 are still literal data from the table (already
// progressive); the double-progression trigger is a hook for the
// persistence/session layer to apply when it extends a block, not something
// this module can decide on its own.
import { DayId, ExerciseBlock, SetGroup, Week } from "./types";
import { kgToHalf, roundToIncrement } from "./units";
import { EXERCISE_NAMES } from "./exerciseNames";

export type AccessoryStepKind = "dumbbell" | "cableMachine" | "bodyweightLoad" | "bodyweightReps" | "bodyweightSeconds" | "barbell";

// Explicit placement group, per the session order rule, rather than relying
// on array position — "benchAcc" accessories render right after that day's
// bench variation (before the squat/deadlift), "shoulderAcc" sits right
// after Day 3's OHP and before its squat, everything else is the
// squat/deadlift accessory block at the end of the day.
export type AccessoryGroup = "benchAcc" | "shoulderAcc" | "legAcc";

export interface AccessorySpec {
  exerciseName: string;
  dayId: DayId;
  group: AccessoryGroup;
  stepKind: AccessoryStepKind;
  reps: number[]; // per set, constant across weeks (the usual case — the LOAD varies by week instead)
  repsPerWeek?: number[][]; // overrides `reps` per week — for the two bodyweight-reps/seconds accessories, where the rep/second count is what varies by week instead of a load
  repRangeMax?: number[]; // present for rep-range accessories, per set
  weekLoadsKg: (number[] | null)[]; // index 0-3 = week 1-4; null entries = bodyweight-only set (no load column)
  lastSetAmrap?: boolean;
  cap?: { atValue: number; thenStepKg: number }; // for bodyweightReps/bodyweightSeconds: value cap, then switch to +kg
}

const { cableTricepsPushdown, cableOverheadTricepsExtension, leverLegExtension, hangingLegHipRaise, weightedFrontPlank, cableKneelingCrunch } = EXERCISE_NAMES;
const { dumbbellBenchPress, weightedPullUp, cableSeatedRow, dumbbellInclineBicepsCurl, dumbbellHammerCurl, dumbbellOneArmReverseWristCurl } = EXERCISE_NAMES;
const { weightedTricepDips, dumbbellSeatedShoulderPress, dumbbellLateralRaise, leverSeatedReverseFly, leverSeatedCalfRaise, ohp } = EXERCISE_NAMES;
const { leverChestPress, dumbbellOneArmRow, dumbbellRomanianDeadlift, leverLyingLegCurl, leverSeatedLegCurl } = EXERCISE_NAMES;

export const ACCESSORIES: AccessorySpec[] = [
  // ---- Day 1 ---- (bench accessories, then squat accessories)
  { exerciseName: cableTricepsPushdown, dayId: 1, group: "benchAcc", stepKind: "cableMachine", reps: [10, 10, 8], weekLoadsKg: [[80, 80, 85], [82.5, 82.5, 87.5], [85, 85, 90], [87.5, 87.5, 92.5]] },
  { exerciseName: cableOverheadTricepsExtension, dayId: 1, group: "benchAcc", stepKind: "cableMachine", reps: [10, 10, 10], weekLoadsKg: [[60, 60, 65], [62.5, 62.5, 67.5], [65, 65, 70], [67.5, 67.5, 72.5]] },
  {
    exerciseName: leverLegExtension,
    dayId: 1,
    group: "legAcc",
    stepKind: "cableMachine",
    reps: [12, 12, 12],
    repRangeMax: [15, 15, 15],
    weekLoadsKg: [[60, 60, 60], [60, 60, 60], [60, 60, 60], [60, 60, 60]],
  },
  {
    exerciseName: hangingLegHipRaise,
    dayId: 1,
    group: "legAcc",
    stepKind: "bodyweightReps",
    reps: [8, 8, 8],
    repsPerWeek: [[8, 8, 8], [9, 9, 9], [10, 10, 10], [11, 11, 11]],
    weekLoadsKg: [null, null, null, null],
    cap: { atValue: 15, thenStepKg: 1 },
  },
  {
    exerciseName: weightedFrontPlank,
    dayId: 1,
    group: "legAcc",
    stepKind: "bodyweightSeconds",
    reps: [60, 60, 60],
    repsPerWeek: [[60, 60, 60], [60, 60, 60], [75, 75, 75], [90, 90, 90]],
    weekLoadsKg: [null, null, null, null],
    cap: { atValue: 90, thenStepKg: 2.5 },
  },
  { exerciseName: cableKneelingCrunch, dayId: 1, group: "legAcc", stepKind: "cableMachine", reps: [10, 10], weekLoadsKg: [[10, 10], [12, 12], [14, 14], [16, 16]] },

  // ---- Day 2 ---- (bench accessory, then deadlift accessories)
  { exerciseName: dumbbellBenchPress, dayId: 2, group: "benchAcc", stepKind: "dumbbell", reps: [10, 10, 8], weekLoadsKg: [[30, 30, 34], [32, 32, 36], [34, 34, 38], [36, 36, 40]] },
  {
    exerciseName: weightedPullUp,
    dayId: 2,
    group: "legAcc",
    stepKind: "bodyweightLoad",
    reps: [6, 6, 10],
    weekLoadsKg: [[15, 12.5, 0], [17.5, 15, 0], [20, 17.5, 0], [22.5, 20, 0]],
  },
  { exerciseName: cableSeatedRow, dayId: 2, group: "legAcc", stepKind: "cableMachine", reps: [8, 8, 10], weekLoadsKg: [[77.5, 77.5, 72.5], [80, 80, 75], [82.5, 82.5, 77.5], [85, 85, 80]] },
  { exerciseName: dumbbellInclineBicepsCurl, dayId: 2, group: "legAcc", stepKind: "dumbbell", reps: [8, 8, 8], weekLoadsKg: [[14, 16, 16], [16, 16, 18], [18, 18, 18], [18, 18, 20]] },
  { exerciseName: dumbbellHammerCurl, dayId: 2, group: "legAcc", stepKind: "dumbbell", reps: [10, 10], weekLoadsKg: [[16, 18], [18, 20], [20, 22], [22, 24]] },
  { exerciseName: dumbbellOneArmReverseWristCurl, dayId: 2, group: "legAcc", stepKind: "dumbbell", reps: [8, 8, 8], weekLoadsKg: [[10, 10, 10], [10, 10, 11], [11, 11, 12], [12, 12, 12]] },

  // ---- Day 3 ---- (bench accessory, then shoulder accessories after OHP, then squat accessory)
  { exerciseName: weightedTricepDips, dayId: 3, group: "benchAcc", stepKind: "bodyweightLoad", reps: [10, 10], weekLoadsKg: [[17.5, 17.5], [20, 20], [25, 25], [27.5, 27.5]] },
  // OHP used to be a tracked main lift with its own %-of-max wave/deload —
  // it's now a normal shoulder accessory like the rest of this group: a
  // flat load the lifter sets themselves and nudges via Override between
  // blocks, same ~50% auto-warmup as every other accessory below.
  { exerciseName: ohp, dayId: 3, group: "shoulderAcc", stepKind: "barbell", reps: [8, 8], weekLoadsKg: [[40, 40], [40, 40], [40, 40], [40, 40]] },
  {
    exerciseName: dumbbellSeatedShoulderPress,
    dayId: 3,
    group: "shoulderAcc",
    stepKind: "dumbbell",
    reps: [8, 8],
    repRangeMax: [10, 10],
    weekLoadsKg: [[20, 20], [22, 22], [24, 24], [26, 26]],
  },
  { exerciseName: dumbbellLateralRaise, dayId: 3, group: "shoulderAcc", stepKind: "dumbbell", reps: [10, 10], weekLoadsKg: [[14, 14], [16, 16], [18, 18], [20, 20]] },
  { exerciseName: leverSeatedReverseFly, dayId: 3, group: "shoulderAcc", stepKind: "cableMachine", reps: [10, 10], weekLoadsKg: [[40, 40], [42.5, 42.5], [45, 45], [47.5, 47.5]] },
  {
    exerciseName: leverSeatedCalfRaise,
    dayId: 3,
    group: "legAcc",
    stepKind: "cableMachine",
    reps: [10, 10, 8],
    weekLoadsKg: [[65, 75, 85], [70, 80, 90], [75, 85, 95], [80, 90, 100]],
    lastSetAmrap: true,
  },

  // ---- Day 4 ---- (bench accessory, then deadlift accessories)
  { exerciseName: leverChestPress, dayId: 4, group: "benchAcc", stepKind: "cableMachine", reps: [10, 10, 10], weekLoadsKg: [[80, 90, 90], [85, 95, 95], [90, 100, 100], [95, 105, 105]] },
  {
    exerciseName: dumbbellOneArmRow,
    dayId: 4,
    group: "legAcc",
    stepKind: "dumbbell",
    reps: [6, 6],
    repRangeMax: [8, 8],
    weekLoadsKg: [[40, 40], [42, 42], [44, 44], [46, 46]],
  },
  { exerciseName: dumbbellRomanianDeadlift, dayId: 4, group: "legAcc", stepKind: "dumbbell", reps: [8, 8], weekLoadsKg: [[30, 36], [32, 38], [34, 40], [36, 42]] },
  { exerciseName: leverLyingLegCurl, dayId: 4, group: "legAcc", stepKind: "cableMachine", reps: [10, 10], weekLoadsKg: [[50, 70], [52.5, 72.5], [55, 75], [57.5, 77.5]] },
  { exerciseName: leverSeatedLegCurl, dayId: 4, group: "legAcc", stepKind: "cableMachine", reps: [8, 8], weekLoadsKg: [[60, 70], [62.5, 72.5], [65, 75], [67.5, 77.5]] },
];

// Accessory RIR rule: RIR 3 across the board, last set RIR 2, and one RIR
// lower from week 3 on (so weeks 1-2 last set = 2, weeks 3-4 last set = 1;
// non-last sets weeks 1-2 = 3, weeks 3-4 = 2).
function accessoryRir(weekNumber: number, isLastSet: boolean): number {
  const base = isLastSet ? 2 : 3;
  return weekNumber >= 3 ? Math.max(0, base - 1) : base;
}

function stepHalfFor(kind: AccessoryStepKind, dumbbellStepHalf: number, cableStepHalf: number, barbellStepHalf: number): number {
  if (kind === "dumbbell") return dumbbellStepHalf;
  if (kind === "cableMachine") return cableStepHalf;
  if (kind === "barbell") return barbellStepHalf;
  if (kind === "bodyweightLoad") return kgToHalf(2.5); // "weighted bodyweight +2.5 kg"
  return 0; // reps/seconds types step by count, handled separately
}

export function buildAccessoryWaveWeek(
  spec: AccessorySpec,
  weekIndex: number,
  weekNumber: number,
  dumbbellStepHalf: number,
  cableStepHalf: number,
  barbellStepHalf: number
): SetGroup[] {
  // Accessory/bodybuilding weight never moves within a block — the only
  // progression happens between blocks, decided by the lifter's close-out
  // feedback (see ROLE_LEGEND/CloseSheet). `weekIndex` is still threaded
  // through for RIR tightening below, but load/reps always read week 1's
  // row of the table, regardless of which week this actually is.
  const loads = spec.weekLoadsKg[0];
  const repsThisWeek = spec.repsPerWeek?.[0] ?? spec.reps;
  const nSets = spec.reps.length;
  const incrementHalf = stepHalfFor(spec.stepKind, dumbbellStepHalf, cableStepHalf, barbellStepHalf);
  return Array.from({ length: nSets }, (_, setIdx) => {
    const isLast = setIdx === nSets - 1;
    const loadKg = loads ? loads[setIdx] : null;
    const weightHalf = loadKg != null ? roundToIncrement(kgToHalf(loadKg), incrementHalf || 1) : 0;
    const isAmrap = !!spec.lastSetAmrap && isLast;
    return {
      key: "single" as const,
      sets: 1,
      reps: repsThisWeek[setIdx],
      repRangeMax: spec.repRangeMax?.[setIdx],
      weightHalf,
      targetPercent: null,
      actualPercent: null,
      prescribedRir: accessoryRir(weekNumber, isLast),
      estimatedRir: null,
      isAmrap,
      calcChain: loadKg != null ? `week ${weekNumber} table: ${loadKg} kg → ${weightHalf / 2} kg` : `bodyweight, ${repsThisWeek[setIdx]} reps (week ${weekNumber} table)`,
    };
  });
}

// Deload: 2 sets at ~75% of week 1's load, rounded to the exercise's
// increment, RIR 3 (last-set-AMRAP exercises keep the AMRAP flag).
export function buildAccessoryDeload(spec: AccessorySpec, dumbbellStepHalf: number, cableStepHalf: number, barbellStepHalf: number): SetGroup[] {
  const week1 = spec.weekLoadsKg[0];
  const week1Reps = spec.repsPerWeek?.[0] ?? spec.reps;
  const incrementHalf = stepHalfFor(spec.stepKind, dumbbellStepHalf, cableStepHalf, barbellStepHalf);
  const setCount = Math.min(2, spec.reps.length);
  const isBodyweightMetric = spec.stepKind === "bodyweightReps" || spec.stepKind === "bodyweightSeconds";
  return Array.from({ length: setCount }, (_, setIdx) => {
    const isLast = setIdx === setCount - 1;
    const loadKg = week1 ? week1[setIdx] : null;
    const deloadHalf = loadKg != null ? roundToIncrement(kgToHalf(loadKg) * 0.75, incrementHalf || 1) : 0;
    const deloadReps = isBodyweightMetric ? Math.max(1, Math.round(week1Reps[setIdx] * 0.75)) : spec.reps[setIdx];
    return {
      key: "single" as const,
      sets: 1,
      reps: deloadReps,
      weightHalf: deloadHalf,
      targetPercent: null,
      actualPercent: null,
      prescribedRir: 3,
      estimatedRir: null,
      isAmrap: !!spec.lastSetAmrap && isLast,
      calcChain: loadKg != null ? `75% of week 1's ${loadKg} kg → ${deloadHalf / 2} kg` : `75% of week 1's ${week1Reps[setIdx]} → ${deloadReps}`,
    };
  });
}

// Extension week: accessory/bodybuilding weight stays flat (same as every
// other week in the block — see buildAccessoryWaveWeek above). Only the
// calcChain note changes to make that explicit; bodyweight reps/seconds
// types also hold at their week-1 count rather than continuing to climb.
export function holdAccessoryGroups(prevGroups: SetGroup[]): SetGroup[] {
  return prevGroups.map((g) => ({ ...g, calcChain: `held flat for this block → ${g.weightHalf / 2} kg` }));
}
