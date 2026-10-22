import { BumpSetting } from "./types";
import { halfToKg, kgToHalf, pctOfMaxHalf } from "./units";

export type LiftDecision = "clean" | "grind" | "missed";

// e1RM from the final progressive week's heaviest top-line set. Returns null
// for sets above 10 reps ("ignore sets above 10 reps") — caller should fall
// back to holding the max when this happens and nothing else qualifies.
// "using reps achieved only when RIR is not logged" means the (reps +
// loggedRIR) formula naturally degrades to plain reps when loggedRIR is 0/absent.
export function e1rmFromTopSet(weightHalf: number, reps: number, loggedRir: number | null): number | null {
  if (reps > 10) return null;
  const bonus = loggedRir ?? 0;
  const weightKg = halfToKg(weightHalf);
  const e1rmKg = weightKg * (1 + (reps + bonus) / 30);
  const flooredKg = Math.floor(e1rmKg * 2) / 2; // round DOWN to nearest 0.5kg
  return kgToHalf(flooredKg);
}

// clamp(roundDown(e1RM), oldMax + minBump, oldMax + maxBump) — the min bump
// is always applied on a clean lift even if e1RM implies less.
export function clampSuggestedMax(oldMaxHalf: number, e1rmHalf: number, bump: BumpSetting): number {
  const lo = oldMaxHalf + bump.minHalf;
  const hi = oldMaxHalf + bump.maxHalf;
  return Math.min(hi, Math.max(lo, e1rmHalf));
}

export function suggestedMaxForLift(oldMaxHalf: number, decision: LiftDecision, e1rmHalf: number | null, bump: BumpSetting): number {
  if (decision !== "clean" || e1rmHalf == null) return oldMaxHalf; // grind/missed/no-usable-e1RM -> hold
  return clampSuggestedMax(oldMaxHalf, e1rmHalf, bump);
}

export interface HigherStartResult {
  maxHalf: number;
  warning: boolean; // true if the guarantee couldn't be met within the max bump
}

// Step 4: for every lift that isn't held, the new block's week 1 first
// working line must be strictly higher than the previous block's week 1. If
// rounding would tie, raise the suggested max in 0.5kg steps (never beyond
// oldMax + maxBump).
export function guaranteeHigherStart(suggestedMaxHalf: number, oldMaxHalf: number, maxBumpHalf: number, firstWeekPct: number, incrementHalf: number): HigherStartResult {
  const oldWeek1 = pctOfMaxHalf(oldMaxHalf, firstWeekPct, incrementHalf);
  const cap = oldMaxHalf + maxBumpHalf;
  let candidate = suggestedMaxHalf;
  while (pctOfMaxHalf(candidate, firstWeekPct, incrementHalf) <= oldWeek1 && candidate < cap) {
    candidate += 1; // 0.5kg steps
  }
  const newWeek1 = pctOfMaxHalf(candidate, firstWeekPct, incrementHalf);
  return { maxHalf: candidate, warning: newWeek1 <= oldWeek1 };
}

// Step 5: accessory carry-forward. A block with N extension weeks (capped at
// 3) restarts `(1 + min(N, 3)) * step` higher. Held accessories repeat the
// old week 1 load.
export function accessoryNextWeek1Half(oldWeek1Half: number, stepHalf: number, extensionWeeksTaken: number, held: boolean): number {
  if (held) return oldWeek1Half;
  return oldWeek1Half + (1 + Math.min(extensionWeeksTaken, 3)) * stepHalf;
}
