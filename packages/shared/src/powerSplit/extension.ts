import { barbellIncrementHalf, isCoarsePlates, DayId, ExerciseBlock, LiftId, PlateSettings, SetGroup, SetGroupKey, Week } from "./types";
import { formatKg } from "./units";
import { recomputeDerived, warmupGroups } from "./engine";
import { accessoryWarmup } from "./warmups";
import { ACCESSORIES, stepAccessoryGroups } from "./accessories";

const TOP_LIKE: SetGroupKey[] = ["work", "top", "ramp2"];
const BACKOFF_LIKE: SetGroupKey[] = ["backoff", "ramp1"];

// Default step for every barbell lift = barbellIncrement; with very fine
// plates (increment below 2kg / 4 half-units) the default step is the
// smallest multiple of the increment that is at least 2kg.
export function defaultStepHalf(incrementHalf: number): number {
  if (incrementHalf >= 4) return incrementHalf;
  return Math.ceil(4 / incrementHalf) * incrementHalf;
}

function maxHalfFor(liftId: LiftId | null, maxes: { squatHalf: number; benchHalf: number; deadliftHalf: number; ohpHalf: number }): number | null {
  if (liftId === "squat") return maxes.squatHalf;
  if (liftId === "bench") return maxes.benchHalf;
  if (liftId === "deadlift") return maxes.deadliftHalf;
  if (liftId === "ohp") return maxes.ohpHalf;
  return null;
}

// Finds the most recent progressive (wave or extension) week — the source
// for the next extension week. The deload, if present, is never the source.
export function lastProgressiveWeek(weeks: Week[]): Week {
  const progressive = weeks.filter((w) => w.type !== "deload");
  return progressive[progressive.length - 1];
}

export function extensionWeekCount(weeks: Week[]): number {
  return weeks.filter((w) => w.type === "extension").length;
}

function stepExerciseBlock(prev: ExerciseBlock, extIdx: number, stepHalf: number, coarse: boolean, maxHalf: number | null): ExerciseBlock {
  const isConstant = prev.lineId === "d1_incline_bench" || prev.lineId === "d2_paused_bench" || prev.lineId === "d4_close_grip_bench";
  const isUpperBody = prev.liftId === "bench" || prev.liftId === "ohp";
  const staggered = coarse && isUpperBody && !isConstant;
  const topShouldStep = extIdx % 2 === 1; // odd extension weeks: top/work steps, backoff holds

  const newGroups: SetGroup[] = prev.groups
    .filter((g) => !g.isWarmup)
    .map((g) => {
      if (isConstant) {
        return { ...g, calcChain: `constant line, follows the max → ${formatKg(g.weightHalf)} kg`, flatNote: undefined, staggeredNote: undefined, overrideApplied: false };
      }
      let step = stepHalf;
      let staggeredNote: string | undefined;
      if (staggered) {
        const isTopLike = TOP_LIKE.includes(g.key);
        const shouldStep = isTopLike ? topShouldStep : !topShouldStep;
        if (!shouldStep) {
          step = 0;
          staggeredNote = "staggered, moves next week";
        }
      }
      const newWeight = g.weightHalf + step;
      return {
        ...g,
        weightHalf: newWeight,
        calcChain: `previous ${formatKg(g.weightHalf)} + step ${formatKg(step)} = ${formatKg(newWeight)} kg`,
        flatNote: undefined,
        staggeredNote,
        overrideApplied: false,
      };
    });

  const derived = recomputeDerived(newGroups, maxHalf);
  return { ...prev, groups: derived };
}

export interface ExtensionInputs {
  plates: PlateSettings;
  maxes: { squatHalf: number; benchHalf: number; deadliftHalf: number; ohpHalf: number };
}

// Computes the next extension week from the block's current weeks. Pure —
// does not mutate `weeks`. Caller is responsible for inserting it before the
// deload and persisting (the "Add week" transaction).
export function buildExtensionWeek(weeks: Week[], inputs: ExtensionInputs): Week {
  const source = lastProgressiveWeek(weeks);
  const incrementHalf = barbellIncrementHalf(inputs.plates);
  const stepHalf = defaultStepHalf(incrementHalf);
  const coarse = isCoarsePlates(inputs.plates);
  const extIdx = extensionWeekCount(weeks) + 1;
  const newWeekNumber = source.weekNumber + 1;

  const days = {} as Record<DayId, ExerciseBlock[]>;
  for (const dayId of [1, 2, 3, 4] as DayId[]) {
    days[dayId] = source.days[dayId].map((ex) => {
      if (ex.lineId === null) {
        // Accessory — step via its own equipment increment (dumbbell/cable/
        // bodyweight-with-cap), never the barbell increment.
        const spec = ACCESSORIES.find((a) => a.exerciseName === ex.exerciseName && a.dayId === ex.dayId);
        if (!spec) return ex; // shouldn't happen; fail open rather than throw mid-generation
        const prevWorking = ex.groups.filter((g) => !g.isWarmup);
        // Holds are applied as a post-process over the whole block
        // (applyAccessoryHolds in accessories.ts), not here — this always
        // steps normally, same as every other accessory.
        const newWorking = stepAccessoryGroups(prevWorking, spec, inputs.plates.dumbbellStepHalf, inputs.plates.cableStepHalf);
        const incrementHalfForWarmup = spec.stepKind === "dumbbell" ? inputs.plates.dumbbellStepHalf : spec.stepKind === "cableMachine" ? inputs.plates.cableStepHalf : 1;
        const wuHalf = accessoryWarmup(newWorking[0]?.weightHalf ?? null, incrementHalfForWarmup);
        const wuGroups: SetGroup[] = wuHalf != null ? [{ ...newWorking[0], sets: 1, weightHalf: wuHalf, isWarmup: true, prescribedRir: null, estimatedRir: null, calcChain: `~50% of first working load → ${formatKg(wuHalf)} kg` }] : [];
        return { ...ex, groups: [...wuGroups, ...newWorking] };
      }
      const maxHalf = maxHalfFor(ex.liftId, inputs.maxes);
      const working = stepExerciseBlock(ex, extIdx, stepHalf, coarse, maxHalf);
      const wu = warmupGroups(working.groups[0].weightHalf, inputs.plates);
      return { ...working, groups: [...wu, ...working.groups] };
    });
  }

  return { weekNumber: newWeekNumber, type: "extension", locked: false, days };
}

// "Add week" transaction: validates the block isn't already past the
// deload, builds the new week, and returns the new weeks array with the
// extension inserted before the deload (deload is re-numbered to stay last,
// but its own content never changes).
export function addExtensionWeek(weeks: Week[], inputs: ExtensionInputs): Week[] {
  const deloadIdx = weeks.findIndex((w) => w.type === "deload");
  if (deloadIdx === -1) throw new Error("Block has no deload week — cannot add an extension week");
  const newWeek = buildExtensionWeek(weeks, inputs);
  const deload = weeks[deloadIdx];
  const result = [...weeks.slice(0, deloadIdx), newWeek, { ...deload, weekNumber: newWeek.weekNumber + 1 }];
  return result;
}

// "Remove last added week" — only valid while that week is unlocked.
export function removeLastExtensionWeek(weeks: Week[]): Week[] {
  const deloadIdx = weeks.findIndex((w) => w.type === "deload");
  if (deloadIdx === -1 || deloadIdx === 0) throw new Error("No extension week to remove");
  const last = weeks[deloadIdx - 1];
  if (last.type !== "extension") throw new Error("Last progressive week is not an extension week");
  if (last.locked) throw new Error("Cannot remove a locked week");
  const deload = weeks[deloadIdx];
  return [...weeks.slice(0, deloadIdx - 1), { ...deload, weekNumber: last.weekNumber }];
}
