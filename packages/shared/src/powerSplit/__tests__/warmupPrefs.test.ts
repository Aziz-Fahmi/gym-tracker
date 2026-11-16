import { describe, expect, it } from "vitest";
import { generateBlock } from "../engine";
import { applyWarmupPrefs } from "../warmupPrefs";
import { kgToHalf, kgToHalfRaw, halfToKg } from "../units";
import { PlateSettings, WarmupPref } from "../types";

const FINE_PLATES: PlateSettings = {
  unit: "kg",
  barWeightHalf: kgToHalf(20),
  smallestPlateHalf: kgToHalfRaw(1.25),
  dumbbellStepHalf: kgToHalf(2),
  cableStepHalf: kgToHalf(2.5),
};

const MAXES = {
  benchHalf: kgToHalf(95),
  squatHalf: kgToHalf(160),
  deadliftHalf: kgToHalf(190),
  ohpHalf: kgToHalf(60),
};

function findEx(weeks: ReturnType<typeof generateBlock>["weeks"], weekNumber: number, dayId: 1 | 2 | 3 | 4, lineId: string) {
  const week = weeks.find((w) => w.weekNumber === weekNumber);
  if (!week) throw new Error(`week ${weekNumber} not found`);
  const ex = week.days[dayId].find((e) => e.lineId === lineId);
  if (!ex) throw new Error(`line ${lineId} not found on day ${dayId} week ${weekNumber}`);
  return ex;
}

describe("applyWarmupPrefs", () => {
  const { weeks: baseWeeks } = generateBlock({ plates: FINE_PLATES, maxes: MAXES, overrides: [] });

  const prefs: WarmupPref[] = [{ id: "p1", exerciseName: "Barbell Full Squat", sets: 4, fromWeek: 3, createdAt: new Date().toISOString() }];

  const weeks = applyWarmupPrefs(baseWeeks, prefs, FINE_PLATES, MAXES);

  it("leaves weeks before fromWeek at the default 2 warm-ups", () => {
    for (const wn of [1, 2]) {
      const ex = findEx(weeks, wn, 1, "d1_squat_work");
      expect(ex.groups.filter((g) => g.isWarmup)).toHaveLength(2);
    }
  });

  it("gives week 3 onward the preferred 4 warm-ups, ramping 45%-70% off the working weight", () => {
    const ex = findEx(weeks, 3, 1, "d1_squat_work");
    const warmups = ex.groups.filter((g) => g.isWarmup);
    expect(warmups).toHaveLength(4);
    const working = ex.groups.find((g) => !g.isWarmup)!;
    const pctsOf = warmups.map((g) => Math.round((g.weightHalf / working.weightHalf) * 100));
    expect(pctsOf[0]).toBeLessThanOrEqual(46);
    expect(pctsOf[0]).toBeGreaterThanOrEqual(44);
    expect(pctsOf[pctsOf.length - 1]).toBeLessThanOrEqual(71);
    expect(pctsOf[pctsOf.length - 1]).toBeGreaterThanOrEqual(69);
    // monotonically increasing ramp
    for (let i = 1; i < warmups.length; i++) {
      expect(warmups[i].weightHalf).toBeGreaterThanOrEqual(warmups[i - 1].weightHalf);
    }
  });

  it("leaves accessories and other main lifts untouched", () => {
    const bench = findEx(weeks, 3, 1, "d1_bench_work");
    expect(bench.groups.filter((g) => g.isWarmup)).toHaveLength(2);
  });

  it("is a no-op with no prefs", () => {
    expect(applyWarmupPrefs(baseWeeks, [], FINE_PLATES, MAXES)).toBe(baseWeeks);
  });

  it("locked weeks are left byte-identical even when fromWeek applies", () => {
    const lockedBase = baseWeeks.map((w) => (w.weekNumber === 3 ? { ...w, locked: true } : w));
    const result = applyWarmupPrefs(lockedBase, prefs, FINE_PLATES, MAXES);
    const week3 = result.find((w) => w.weekNumber === 3)!;
    expect(week3).toBe(lockedBase.find((w) => w.weekNumber === 3));
  });
});
