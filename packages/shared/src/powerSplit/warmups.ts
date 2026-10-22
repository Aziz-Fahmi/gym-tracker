import { roundToIncrement } from "./units";

// Main lift: exactly 2 warm-up sets of 6 reps, ~45% and ~70% of the first
// working weight (the exercise's first non-warmup group), rounded to the
// barbell increment, never below the bar.
export function mainLiftWarmups(firstWorkingWeightHalf: number, barWeightHalf: number, incrementHalf: number): [number, number] {
  const w1 = Math.max(barWeightHalf, roundToIncrement(firstWorkingWeightHalf * 0.45, incrementHalf));
  const w2 = Math.max(barWeightHalf, roundToIncrement(firstWorkingWeightHalf * 0.7, incrementHalf));
  return [w1, w2];
}

// Accessory: exactly 1 warm-up set, ~50% of the first working load, rounded
// to that exercise's own increment (dumbbell/cable/machine step). Returns
// null for bodyweight/reps-only accessories with no load to scale.
export function accessoryWarmup(firstLoadHalf: number | null, incrementHalf: number): number | null {
  if (firstLoadHalf == null || firstLoadHalf <= 0) return null;
  return roundToIncrement(firstLoadHalf * 0.5, incrementHalf);
}
