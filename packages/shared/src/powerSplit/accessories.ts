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

export type AccessoryStepKind = "dumbbell" | "cableMachine" | "bodyweightLoad" | "bodyweightReps" | "bodyweightSeconds";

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

const { cableTricepsPushdown, cableOverheadTricepsExtension, leverLegExtension, hangingLegHipRaise, weightedFrontPlank, weightedRussianTwist } = EXERCISE_NAMES;
const { dumbbellBenchPress, weightedPullUp, cableSeatedRow, dumbbellInclineBicepsCurl, dumbbellHammerCurl, dumbbellOneArmReverseWristCurl } = EXERCISE_NAMES;
const { weightedTricepDips, dumbbellSeatedShoulderPress, dumbbellLateralRaise, leverSeatedReverseFly, leverSeatedCalfRaise } = EXERCISE_NAMES;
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
    reps: [8],
    repsPerWeek: [[8], [9], [10], [11]],
    weekLoadsKg: [null, null, null, null],
    cap: { atValue: 15, thenStepKg: 1 },
  },
  {
    exerciseName: weightedFrontPlank,
    dayId: 1,
    group: "legAcc",
    stepKind: "bodyweightSeconds",
    reps: [60],
    repsPerWeek: [[60], [60], [75], [90]],
    weekLoadsKg: [null, null, null, null],
    cap: { atValue: 90, thenStepKg: 2.5 },
  },
  { exerciseName: weightedRussianTwist, dayId: 1, group: "legAcc", stepKind: "dumbbell", reps: [10, 10], weekLoadsKg: [[10, 10], [12, 12], [14, 14], [16, 16]] },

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

function stepHalfFor(kind: AccessoryStepKind, dumbbellStepHalf: number, cableStepHalf: number): number {
  if (kind === "dumbbell") return dumbbellStepHalf;
  if (kind === "cableMachine") return cableStepHalf;
  if (kind === "bodyweightLoad") return kgToHalf(2.5); // "weighted bodyweight +2.5 kg"
  return 0; // reps/seconds types step by count, handled separately
}

export function buildAccessoryWaveWeek(spec: AccessorySpec, weekIndex: number, weekNumber: number, dumbbellStepHalf: number, cableStepHalf: number): SetGroup[] {
  const loads = spec.weekLoadsKg[weekIndex];
  const repsThisWeek = spec.repsPerWeek?.[weekIndex] ?? spec.reps;
  const nSets = spec.reps.length;
  const incrementHalf = stepHalfFor(spec.stepKind, dumbbellStepHalf, cableStepHalf);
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
export function buildAccessoryDeload(spec: AccessorySpec, dumbbellStepHalf: number, cableStepHalf: number): SetGroup[] {
  const week1 = spec.weekLoadsKg[0];
  const week1Reps = spec.repsPerWeek?.[0] ?? spec.reps;
  const incrementHalf = stepHalfFor(spec.stepKind, dumbbellStepHalf, cableStepHalf);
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

// Extension week: previous final load + this exercise's step. Bodyweight
// reps/seconds types progress by +1 rep / +15s until their cap, then switch
// to the capped load step instead of holding.
export function stepAccessoryGroups(prevGroups: SetGroup[], spec: AccessorySpec, dumbbellStepHalf: number, cableStepHalf: number): SetGroup[] {
  const incrementHalf = stepHalfFor(spec.stepKind, dumbbellStepHalf, cableStepHalf);
  return prevGroups.map((g, idx) => {
    if (spec.stepKind === "bodyweightReps" || spec.stepKind === "bodyweightSeconds") {
      const cap = spec.cap!;
      if (g.weightHalf > 0 || g.reps >= cap.atValue) {
        // Already past the cap (or already carrying load) — keep stepping by load.
        const loadStepHalf = kgToHalf(cap.thenStepKg);
        return { ...g, weightHalf: g.weightHalf + loadStepHalf, calcChain: `previous ${g.weightHalf / 2}kg load + step ${cap.thenStepKg}kg` };
      }
      const nextReps = Math.min(cap.atValue, g.reps + (spec.stepKind === "bodyweightSeconds" ? 15 : 1));
      return { ...g, reps: nextReps, calcChain: `previous ${g.reps} + step → ${nextReps}` };
    }
    const step = idx === prevGroups.length - 1 || spec.stepKind !== "bodyweightLoad" ? incrementHalf : incrementHalf;
    // Weighted-bodyweight exercises whose week-1 table already fixes a set at
    // 0 (pure bodyweight, no added load) stay at 0 forever — that set was
    // never a loaded line to begin with (e.g. Weighted Pull-Up's 3rd set).
    if (spec.stepKind === "bodyweightLoad" && g.weightHalf === 0 && spec.weekLoadsKg.every((wk) => wk && wk[idx] === 0)) {
      return { ...g, calcChain: "bodyweight only, no added load" };
    }
    const newWeight = g.weightHalf + step;
    return { ...g, weightHalf: newWeight, calcChain: `previous ${g.weightHalf / 2}kg + step ${step / 2}kg = ${newWeight / 2}kg` };
  });
}

export interface HeldAccessory {
  name: string;
  // Week number whose weight this accessory is frozen at — every later
  // non-deload week (whether a wave week 2-4 or an extension week) is
  // overwritten with that week's working weight/reps instead of following
  // its own literal table or step. A lifter can start holding mid-block, so
  // this is "since this week", not "since week 1".
  sinceWeek: number;
}

// Post-processes already-generated weeks (wave + extension) to freeze held
// accessories from their `sinceWeek` onward. Deliberately NOT folded into
// generateBlock/buildExtensionWeek — those stay pure functions of the
// literal table, and this is a separate, optional overlay applied by the
// server after the fact, so the 70+ existing engine tests (which never pass
// a hold list) are unaffected.
export function applyAccessoryHolds(weeks: Week[], held: HeldAccessory[]): Week[] {
  if (held.length === 0) return weeks;
  const sinceWeekByName = new Map(held.map((h) => [h.name, h.sinceWeek]));
  return weeks.map((week) => {
    if (week.type === "deload") return week; // deload keeps its own 75%-of-week1 rule regardless of hold
    let changedAnyDay = false;
    const days = {} as Record<DayId, ExerciseBlock[]>;
    for (const dayId of [1, 2, 3, 4] as DayId[]) {
      days[dayId] = week.days[dayId].map((ex): ExerciseBlock => {
        if (ex.lineId !== null) return ex; // only accessories can be held
        const sinceWeek = sinceWeekByName.get(ex.exerciseName);
        if (sinceWeek == null || week.weekNumber <= sinceWeek) return ex;
        const sourceWeek = weeks.find((w) => w.weekNumber === sinceWeek);
        const sourceEx = sourceWeek?.days[dayId].find((e) => e.exerciseName === ex.exerciseName && e.lineId === null);
        const sourceWorking = sourceEx?.groups.filter((g) => !g.isWarmup);
        if (!sourceWorking) return ex;
        changedAnyDay = true;
        const warmups = ex.groups.filter((g) => g.isWarmup);
        const working = ex.groups.filter((g) => !g.isWarmup).map((g, idx): SetGroup => {
          const src = sourceWorking[idx];
          if (!src) return g;
          return {
            ...g,
            weightHalf: src.weightHalf,
            reps: src.reps,
            flatNote: `held at week ${sinceWeek}'s weight — not incrementing (your setting)`,
            calcChain: `held since week ${sinceWeek}: ${src.weightHalf / 2} kg`,
          };
        });
        return { ...ex, groups: [...warmups, ...working] };
      });
    }
    return changedAnyDay ? { ...week, days } : week;
  });
}
