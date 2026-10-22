import { describe, expect, it } from "vitest";
import { generateBlock } from "../engine";
import { addExtensionWeek } from "../extension";
import { barbellIncrementHalf, PlateSettings } from "../types";
import { isMultipleOf, kgToHalf, kgToHalfRaw } from "../units";

// Simple deterministic PRNG so property tests are reproducible.
function mulberry32(seed: number) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomInRange(rand: () => number, min: number, max: number) {
  return min + rand() * (max - min);
}

const SMALLEST_PLATES_KG = [0.5, 1, 1.25, 2.5];

// Incline bench has its OWN grid by spec ("rounded up to the next multiple
// of 5kg, or of the increment if larger") for its WAVE/EXTENSION weeks only
// — that grid isn't always a multiple of the plain barbell increment (e.g. a
// 2kg increment doesn't divide 5kg), so those weeks' working set is
// deliberately excluded from the generic multiple-of-barbellIncrement
// invariant and checked against its own grid instead, below. Its deload
// week uses the plain increment like every other deload line, so it's NOT
// excluded here.
function allMainGroups(weeks: ReturnType<typeof generateBlock>["weeks"], excludeLineIds: string[] = []) {
  const groups: { weekNumber: number; dayId: number; exerciseName: string; lineId: string | null; weightHalf: number; reps: number }[] = [];
  for (const week of weeks) {
    for (const dayId of [1, 2, 3, 4] as const) {
      for (const ex of week.days[dayId]) {
        if (!ex.isMainLift) continue; // accessories use dumbbell/cable/bodyweight increments, not the barbell increment
        const excluded = ex.lineId != null && excludeLineIds.includes(ex.lineId) && week.type !== "deload";
        for (const g of ex.groups) {
          if (excluded && !g.isWarmup) continue; // warm-ups still use the plain barbell grid
          groups.push({ weekNumber: week.weekNumber, dayId, exerciseName: ex.exerciseName, lineId: ex.lineId, weightHalf: g.weightHalf, reps: g.reps });
        }
      }
    }
  }
  return groups;
}

describe("plate configuration tests", () => {
  for (const smallest of SMALLEST_PLATES_KG) {
    it(`every barbell weight is a multiple of the increment (smallest plate ${smallest}kg)`, () => {
      const plates: PlateSettings = {
        unit: "kg",
        barWeightHalf: kgToHalf(20),
        smallestPlateHalf: kgToHalfRaw(smallest),
        dumbbellStepHalf: kgToHalf(2),
        cableStepHalf: kgToHalf(2.5),
      };
      const incrementHalf = barbellIncrementHalf(plates);
      const maxes = { benchHalf: kgToHalf(95), squatHalf: kgToHalf(160), deadliftHalf: kgToHalf(190), ohpHalf: kgToHalf(60) };
      const { weeks } = generateBlock({ plates, maxes, overrides: [] });
      for (const g of allMainGroups(weeks, ["d1_incline_bench"])) {
        expect(isMultipleOf(g.weightHalf, incrementHalf)).toBe(true);
      }
      const inclineGrid = Math.max(10, incrementHalf);
      for (const week of weeks.filter((w) => w.type !== "deload")) {
        const ex = week.days[1].find((e) => e.lineId === "d1_incline_bench")!;
        for (const g of ex.groups.filter((x) => !x.isWarmup)) expect(isMultipleOf(g.weightHalf, inclineGrid)).toBe(true);
      }
    });
  }

  it("coarse plan activates only above 2.5kg increment", () => {
    const fine: PlateSettings = { unit: "kg", barWeightHalf: kgToHalf(20), smallestPlateHalf: kgToHalfRaw(1.25), dumbbellStepHalf: kgToHalf(2), cableStepHalf: kgToHalf(2.5) };
    const coarse: PlateSettings = { unit: "kg", barWeightHalf: kgToHalf(20), smallestPlateHalf: kgToHalfRaw(2.5), dumbbellStepHalf: kgToHalf(2), cableStepHalf: kgToHalf(2.5) };
    expect(barbellIncrementHalf(fine)).toBe(5); // 2.5kg
    expect(barbellIncrementHalf(coarse)).toBe(10); // 5kg
  });
});

describe("property tests: random maxes/plates", () => {
  const rand = mulberry32(42);
  for (let i = 0; i < 20; i++) {
    const benchKg = Math.round(randomInRange(rand, 40, 200) / 2.5) * 2.5;
    const squatKg = Math.round(randomInRange(rand, 40, 400) / 2.5) * 2.5;
    const deadliftKg = Math.round(randomInRange(rand, 40, 400) / 2.5) * 2.5;
    const ohpKg = Math.round(randomInRange(rand, 40, 150) / 2.5) * 2.5;
    const smallest = SMALLEST_PLATES_KG[i % SMALLEST_PLATES_KG.length];

    it(`case ${i}: bench=${benchKg} squat=${squatKg} deadlift=${deadliftKg} ohp=${ohpKg} smallest=${smallest}`, () => {
      const plates: PlateSettings = {
        unit: "kg",
        barWeightHalf: kgToHalf(20),
        smallestPlateHalf: kgToHalfRaw(smallest),
        dumbbellStepHalf: kgToHalf(2),
        cableStepHalf: kgToHalf(2.5),
      };
      const incrementHalf = barbellIncrementHalf(plates);
      const maxes = { benchHalf: kgToHalf(benchKg), squatHalf: kgToHalf(squatKg), deadliftHalf: kgToHalf(deadliftKg), ohpHalf: kgToHalf(ohpKg) };
      const base = generateBlock({ plates, maxes, overrides: [] });
      let weeks = base.weeks;
      for (let e = 0; e < 2; e++) weeks = addExtensionWeek(weeks, { plates, maxes });

      // All weights are multiples of the increment, none below the bar.
      // Incline bench's working set follows its own 5kg-or-increment grid
      // (see allMainGroups doc) — checked separately below.
      for (const g of allMainGroups(weeks, ["d1_incline_bench"])) {
        expect(isMultipleOf(g.weightHalf, incrementHalf)).toBe(true);
        expect(g.weightHalf).toBeGreaterThanOrEqual(plates.barWeightHalf);
      }
      const inclineGrid = Math.max(10, incrementHalf);
      for (const week of weeks.filter((w) => w.type !== "deload")) {
        const ex = week.days[1].find((e) => e.lineId === "d1_incline_bench")!;
        for (const g of ex.groups.filter((x) => !x.isWarmup)) expect(isMultipleOf(g.weightHalf, inclineGrid)).toBe(true);
      }

      // Weights never decrease week to week, per (dayId, exerciseName, position-in-groups).
      const progressive = weeks.filter((w) => w.type !== "deload").sort((a, b) => a.weekNumber - b.weekNumber);
      for (const dayId of [1, 2, 3, 4] as const) {
        const exNames = Array.from(new Set(progressive.flatMap((w) => w.days[dayId].map((e) => e.exerciseName))));
        for (const exName of exNames) {
          let prevWorking: number[] | null = null;
          for (const week of progressive) {
            const ex = week.days[dayId].find((e) => e.exerciseName === exName);
            if (!ex) continue;
            const w = ex.groups.filter((g) => !g.isWarmup).map((g) => g.weightHalf);
            if (prevWorking && prevWorking.length === w.length) {
              w.forEach((val, idx) => expect(val).toBeGreaterThanOrEqual(prevWorking![idx]));
            }
            prevWorking = w;
          }
        }
      }

      // Warm-ups are monotonic and below the first working weight.
      for (const week of weeks) {
        for (const dayId of [1, 2, 3, 4] as const) {
          for (const ex of week.days[dayId]) {
            const wu = ex.groups.filter((g) => g.isWarmup).map((g) => g.weightHalf);
            const firstWorking = ex.groups.find((g) => !g.isWarmup)?.weightHalf;
            if (wu.length === 2) expect(wu[0]).toBeLessThanOrEqual(wu[1]);
            if (firstWorking != null) for (const w of wu) expect(w).toBeLessThanOrEqual(firstWorking);
          }
        }
      }

      // Main lifts have exactly 2 warm-up rows.
      for (const week of weeks) {
        for (const dayId of [1, 2, 3, 4] as const) {
          for (const ex of week.days[dayId]) {
            if (ex.isMainLift) expect(ex.groups.filter((g) => g.isWarmup).length).toBe(2);
          }
        }
      }

      // No exercise block has more than one AMRAP set.
      for (const week of weeks) {
        for (const dayId of [1, 2, 3, 4] as const) {
          for (const ex of week.days[dayId]) {
            expect(ex.groups.filter((g) => g.isAmrap).length).toBeLessThanOrEqual(1);
          }
        }
      }

      // Each extension week is strictly higher than the previous one on at
      // least one line per lift (top-like groups).
      const extensionWeeks = weeks.filter((w) => w.type === "extension").sort((a, b) => a.weekNumber - b.weekNumber);
      for (let i = 1; i < extensionWeeks.length; i++) {
        for (const dayId of [1, 2, 3, 4] as const) {
          for (const ex of extensionWeeks[i].days[dayId]) {
            if (!ex.isMainLift) continue;
            const isConstant = ex.lineId === "d1_incline_bench" || ex.lineId === "d2_paused_bench" || ex.lineId === "d4_close_grip_bench";
            if (isConstant) continue;
            const prevEx = extensionWeeks[i - 1].days[dayId].find((e) => e.exerciseName === ex.exerciseName && e.lineId === ex.lineId);
            if (!prevEx) continue;
            const cur = ex.groups.filter((g) => !g.isWarmup).map((g) => g.weightHalf);
            const prev = prevEx.groups.filter((g) => !g.isWarmup).map((g) => g.weightHalf);
            const anyHigher = cur.some((v, idx) => v > (prev[idx] ?? -Infinity));
            expect(anyHigher).toBe(true);
          }
        }
      }

      // Recompute is idempotent (same inputs -> byte-identical base weeks).
      const baseAgain = generateBlock({ plates, maxes, overrides: [] });
      expect(JSON.stringify(baseAgain.weeks)).toBe(JSON.stringify(base.weeks));
    });
  }
});
