import { describe, expect, it } from "vitest";
import { e1rmFromTopSet, suggestedMaxForLift, guaranteeHigherStart, accessoryNextWeek1Half } from "../blockClose";
import { DEFAULT_BUMPS } from "../types";
import { kgToHalf, halfToKg } from "../units";

function kg(half: number) {
  return halfToKg(half);
}

describe("block close: e1RM + bump clamping (no logs, planned sets count as achieved)", () => {
  it("bench 87.5x3 clean -> suggested 97.5 (min bump)", () => {
    const e1rm = e1rmFromTopSet(kgToHalf(87.5), 3, null);
    expect(kg(e1rm!)).toBe(96);
    const suggested = suggestedMaxForLift(kgToHalf(95), "clean", e1rm, DEFAULT_BUMPS.bench);
    expect(kg(suggested)).toBe(97.5);
  });

  it("squat 145x3 clean -> suggested 165 (min bump)", () => {
    const e1rm = e1rmFromTopSet(kgToHalf(145), 3, null);
    expect(kg(e1rm!)).toBe(159.5);
    const suggested = suggestedMaxForLift(kgToHalf(160), "clean", e1rm, DEFAULT_BUMPS.squat);
    expect(kg(suggested)).toBe(165);
  });

  it("deadlift 172.5x3 clean -> suggested 195 (min bump)", () => {
    const e1rm = e1rmFromTopSet(kgToHalf(172.5), 3, null);
    expect(kg(e1rm!)).toBe(189.5);
    const suggested = suggestedMaxForLift(kgToHalf(190), "clean", e1rm, DEFAULT_BUMPS.deadlift);
    expect(kg(suggested)).toBe(195);
  });

  it("OHP 60x1 clean -> suggested 62 (inside bump range)", () => {
    const e1rm = e1rmFromTopSet(kgToHalf(60), 1, null);
    expect(kg(e1rm!)).toBe(62);
    const suggested = suggestedMaxForLift(kgToHalf(60), "clean", e1rm, DEFAULT_BUMPS.ohp);
    expect(kg(suggested)).toBe(62);
  });

  it("bench 92.5x3 after 2 extension weeks -> clamped to 100 (max bump)", () => {
    const e1rm = e1rmFromTopSet(kgToHalf(92.5), 3, null);
    expect(kg(e1rm!)).toBe(101.5);
    const suggested = suggestedMaxForLift(kgToHalf(95), "clean", e1rm, DEFAULT_BUMPS.bench);
    expect(kg(suggested)).toBe(100);
  });

  it("grind or missed lift holds the old max", () => {
    const e1rm = e1rmFromTopSet(kgToHalf(87.5), 3, null);
    expect(kg(suggestedMaxForLift(kgToHalf(95), "grind", e1rm, DEFAULT_BUMPS.bench))).toBe(95);
    expect(kg(suggestedMaxForLift(kgToHalf(95), "missed", e1rm, DEFAULT_BUMPS.bench))).toBe(95);
  });

  it("bench held while squat/deadlift/OHP still bump independently", () => {
    const benchHeld = suggestedMaxForLift(kgToHalf(95), "grind", e1rmFromTopSet(kgToHalf(87.5), 3, null), DEFAULT_BUMPS.bench);
    const squatBumped = suggestedMaxForLift(kgToHalf(160), "clean", e1rmFromTopSet(kgToHalf(145), 3, null), DEFAULT_BUMPS.squat);
    const deadliftBumped = suggestedMaxForLift(kgToHalf(190), "clean", e1rmFromTopSet(kgToHalf(172.5), 3, null), DEFAULT_BUMPS.deadlift);
    const ohpBumped = suggestedMaxForLift(kgToHalf(60), "clean", e1rmFromTopSet(kgToHalf(60), 1, null), DEFAULT_BUMPS.ohp);
    expect(kg(benchHeld)).toBe(95);
    expect(kg(squatBumped)).toBe(165);
    expect(kg(deadliftBumped)).toBe(195);
    expect(kg(ohpBumped)).toBe(62);
  });

  it("ignores sets above 10 reps", () => {
    expect(e1rmFromTopSet(kgToHalf(40), 11, null)).toBeNull();
  });
});

describe("block close: higher-start guarantee", () => {
  it("guarantees week 1 strictly higher; new bench max 97.5 -> week1 3x5@74% strictly > old week1 (70)", () => {
    const incrementHalf = 5; // 2.5kg
    const result = guaranteeHigherStart(kgToHalf(97.5), kgToHalf(95), DEFAULT_BUMPS.bench.maxHalf, 74, incrementHalf);
    expect(result.warning).toBe(false);
    expect(kg(result.maxHalf)).toBeGreaterThanOrEqual(97.5);
  });

  it("raises the max in 0.5kg steps when rounding would tie, capped at maxBump", () => {
    // Contrived case where the suggested max ties the old week-1 weight exactly.
    const incrementHalf = 5;
    const oldMaxHalf = kgToHalf(100);
    const oldWeek1 = Math.round((oldMaxHalf * 74) / 100 / incrementHalf) * incrementHalf; // same rounding as pctOfMaxHalf
    // suggestedMax chosen so its week1 ties oldWeek1
    const result = guaranteeHigherStart(oldMaxHalf, oldMaxHalf, DEFAULT_BUMPS.bench.maxHalf, 74, incrementHalf);
    const newWeek1 = Math.round((result.maxHalf * 74) / 100 / incrementHalf) * incrementHalf;
    expect(newWeek1).toBeGreaterThan(oldWeek1);
  });
});

describe("block close: accessory carry-forward", () => {
  it("progressing accessory restarts (1 + extensionWeeks) steps higher, capped at 3", () => {
    expect(kg(accessoryNextWeek1Half(kgToHalf(80), kgToHalf(2.5), 0, false))).toBe(82.5);
    expect(kg(accessoryNextWeek1Half(kgToHalf(80), kgToHalf(2.5), 2, false))).toBe(87.5); // (1+2)*2.5 = 7.5
    expect(kg(accessoryNextWeek1Half(kgToHalf(80), kgToHalf(2.5), 10, false))).toBe(90); // capped at 3 -> (1+3)*2.5=10
  });

  it("held accessory repeats the old week 1 load", () => {
    expect(kg(accessoryNextWeek1Half(kgToHalf(80), kgToHalf(2.5), 2, true))).toBe(80);
  });
});
