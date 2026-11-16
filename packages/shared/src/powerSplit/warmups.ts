import { roundToIncrement } from "./units";

// Percentages for N main-lift warm-up sets, ramping linearly from ~45% to
// ~70% of the first working weight. N=2 (the default everywhere) is
// deliberately the literal [0.45, 0.7] rather than the interpolation
// formula's output for n=2 (which is the same two numbers, but spelled out
// here keeps the historically-tuned default obviously pinned regardless of
// how the general formula evolves). N=1 takes the midpoint; N=0 is none.
export function warmupPercents(count: number): number[] {
  if (count <= 0) return [];
  if (count === 1) return [0.575];
  if (count === 2) return [0.45, 0.7];
  const step = (0.7 - 0.45) / (count - 1);
  return Array.from({ length: count }, (_, i) => 0.45 + i * step);
}

// Main lift: N warm-up sets of 6 reps at the percentages above, rounded to
// the barbell increment, never below the bar. Defaults to the original
// exactly-2-sets (~45%/~70%) scheme — every existing call site keeps that
// behaviour untouched.
export function mainLiftWarmups(firstWorkingWeightHalf: number, barWeightHalf: number, incrementHalf: number, count = 2): number[] {
  return warmupPercents(count).map((pct) => Math.max(barWeightHalf, roundToIncrement(firstWorkingWeightHalf * pct, incrementHalf)));
}

// Accessory: exactly 1 warm-up set, ~50% of the first working load, rounded
// to that exercise's own increment (dumbbell/cable/machine step). Returns
// null for bodyweight/reps-only accessories with no load to scale.
export function accessoryWarmup(firstLoadHalf: number | null, incrementHalf: number): number | null {
  if (firstLoadHalf == null || firstLoadHalf <= 0) return null;
  return roundToIncrement(firstLoadHalf * 0.5, incrementHalf);
}
