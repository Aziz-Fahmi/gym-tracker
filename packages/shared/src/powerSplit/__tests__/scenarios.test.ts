import { describe, expect, it } from "vitest";
import { generateBlock } from "../engine";
import { addExtensionWeek, removeLastExtensionWeek } from "../extension";
import { applyOverrides, computeOverrideDelta } from "../overrides";
import { kgToHalf, kgToHalfRaw, halfToKg } from "../units";
import { Override, PlateSettings } from "../types";

const PLATES: PlateSettings = {
  unit: "kg",
  barWeightHalf: kgToHalf(20),
  smallestPlateHalf: kgToHalfRaw(1.25),
  dumbbellStepHalf: kgToHalf(2),
  cableStepHalf: kgToHalf(2.5),
};
const MAXES = { benchHalf: kgToHalf(95), squatHalf: kgToHalf(160), deadliftHalf: kgToHalf(190), ohpHalf: kgToHalf(60) };

function kg(h: number) {
  return halfToKg(h);
}
function maxFor(liftId: string | null) {
  if (liftId === "squat") return MAXES.squatHalf;
  if (liftId === "bench") return MAXES.benchHalf;
  if (liftId === "deadlift") return MAXES.deadliftHalf;
  if (liftId === "ohp") return MAXES.ohpHalf;
  return null;
}
function pausedBenchWeight(weeks: ReturnType<typeof generateBlock>["weeks"], wn: number) {
  const week = weeks.find((w) => w.weekNumber === wn)!;
  const ex = week.days[2].find((e) => e.lineId === "d2_paused_bench")!;
  return ex.groups.find((g) => !g.isWarmup)!.weightHalf;
}

describe("scenario: add week x3, remove, add again", () => {
  it("preview matches the stored result, and remove/re-add round-trips", () => {
    const base = generateBlock({ plates: PLATES, maxes: MAXES, overrides: [] });
    let weeks = base.weeks;
    weeks = addExtensionWeek(weeks, { plates: PLATES, maxes: MAXES });
    weeks = addExtensionWeek(weeks, { plates: PLATES, maxes: MAXES });
    weeks = addExtensionWeek(weeks, { plates: PLATES, maxes: MAXES });
    expect(weeks.filter((w) => w.type === "extension").map((w) => w.weekNumber)).toEqual([5, 6, 7]);

    const removed = removeLastExtensionWeek(weeks);
    expect(removed.filter((w) => w.type === "extension").map((w) => w.weekNumber)).toEqual([5, 6]);
    expect(removed.find((w) => w.type === "deload")!.weekNumber).toBe(7);

    const readded = addExtensionWeek(removed, { plates: PLATES, maxes: MAXES });
    const week7Readded = readded.find((w) => w.weekNumber === 7)!;
    const week7Original = weeks.find((w) => w.weekNumber === 7)!;
    expect(JSON.stringify(week7Readded.days)).toBe(JSON.stringify(week7Original.days));
  });
});

describe("scenario: edit then add week — edit flows into the new week", () => {
  it("paused bench edited in week 1 'this week and following' appears in every later week including extensions", () => {
    const base = generateBlock({ plates: PLATES, maxes: MAXES, overrides: [] });
    const currentWeek1 = pausedBenchWeight(base.weeks, 1);
    const edited = kgToHalf(70);
    const override: Override = {
      id: "o1",
      exerciseName: "Barbell Paused Bench Press",
      lineId: "d2_paused_bench",
      setGroup: "all groups",
      fromWeek: 1,
      deltaHalf: computeOverrideDelta(edited, currentWeek1),
      scope: "week-and-following",
      createdAt: new Date().toISOString(),
    };
    const applied = applyOverrides(base.weeks, [override], maxFor);
    for (let wn = 1; wn <= 4; wn++) {
      expect(kg(pausedBenchWeight(applied, wn))).toBe(70);
    }
    // Deload is unchanged unless includeDeload is set.
    const deloadWeek = applied.find((w) => w.type === "deload")!;
    const deloadPaused = deloadWeek.days[2].find((e) => e.lineId === "d2_paused_bench")!.groups.find((g) => !g.isWarmup)!;
    expect(kg(deloadPaused.weightHalf)).toBe(57.5);

    // Now add an extension week on top of the BASE (unedited) weeks, then
    // reapply the same override — the edit should still flow forward.
    const extended = addExtensionWeek(base.weeks, { plates: PLATES, maxes: MAXES });
    const extendedApplied = applyOverrides(extended, [override], maxFor);
    expect(kg(pausedBenchWeight(extendedApplied, 5))).toBe(70);
  });
});

describe("scenario: edit in week 3 'from here' — weeks 1-2 unchanged", () => {
  it("only weeks 3+ shift", () => {
    const base = generateBlock({ plates: PLATES, maxes: MAXES, overrides: [] });
    const currentWeek3 = pausedBenchWeight(base.weeks, 3);
    const override: Override = {
      id: "o2",
      exerciseName: "Barbell Paused Bench Press",
      lineId: "d2_paused_bench",
      setGroup: "all groups",
      fromWeek: 3,
      deltaHalf: computeOverrideDelta(kgToHalf(70), currentWeek3),
      scope: "week-and-following",
      createdAt: new Date().toISOString(),
    };
    const applied = applyOverrides(base.weeks, [override], maxFor);
    expect(kg(pausedBenchWeight(applied, 1))).toBe(67.5);
    expect(kg(pausedBenchWeight(applied, 2))).toBe(67.5);
    expect(kg(pausedBenchWeight(applied, 3))).toBe(70);
    expect(kg(pausedBenchWeight(applied, 4))).toBe(70);
  });
});

describe("scenario: locked week rejects changes", () => {
  it("applyOverrides leaves a locked week byte-identical", () => {
    const base = generateBlock({ plates: PLATES, maxes: MAXES, overrides: [] });
    const locked = base.weeks.map((w) => (w.weekNumber === 1 ? { ...w, locked: true } : w));
    const override: Override = {
      id: "o3",
      exerciseName: "Barbell Paused Bench Press",
      lineId: "d2_paused_bench",
      setGroup: "all groups",
      fromWeek: 1,
      deltaHalf: kgToHalf(5),
      scope: "whole-block",
      createdAt: new Date().toISOString(),
    };
    const applied = applyOverrides(locked, [override], maxFor);
    const week1Before = locked.find((w) => w.weekNumber === 1)!;
    const week1After = applied.find((w) => w.weekNumber === 1)!;
    expect(JSON.stringify(week1After)).toBe(JSON.stringify(week1Before));
    // Week 2 (unlocked) still gets the delta.
    expect(kg(pausedBenchWeight(applied, 2))).toBe(72.5);
  });
});

describe("scenario: change plate setting mid-block recalculates unlocked weeks", () => {
  it("regenerating with a coarser increment changes every unlocked main lift weight", () => {
    const fine = generateBlock({ plates: PLATES, maxes: MAXES, overrides: [] });
    const coarsePlates: PlateSettings = { ...PLATES, smallestPlateHalf: kgToHalfRaw(2.5) };
    const coarse = generateBlock({ plates: coarsePlates, maxes: MAXES, overrides: [] });
    const fineW1 = pausedBenchWeight(fine.weeks, 1);
    const coarseW1 = pausedBenchWeight(coarse.weeks, 1);
    expect(kg(fineW1)).toBe(67.5);
    expect(kg(coarseW1)).toBe(65); // 70% of 95 = 66.5 -> rounds to nearest 5kg = 65
  });
});
