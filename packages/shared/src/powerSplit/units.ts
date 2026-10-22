// All weight math happens in integer "half-kg units" (1 unit = 0.5 kg) to
// avoid floating-point drift across many chained roundings (wave weeks ->
// extension weeks -> edits -> block close -> next block). Convert to kg only
// at the edge (display, export, API payloads).

export function kgToHalf(kg: number): number {
  // Round-half-up at the half-kg boundary — inputs (maxes, edits) are
  // already expected to be on a 0.5 kg grid, this just guards float noise
  // (e.g. 0.1 + 0.2 style errors) from accumulating into a wrong unit.
  return Math.round(kg * 2);
}

// Unrounded kg -> half-kg-unit conversion. Unlike `kgToHalf`, this must NOT
// round here — it exists for values that are legitimately NOT on the 0.5kg
// grid (the smallest plate can be 1.25kg, a quarter-kg), where rounding too
// early corrupts the value before it's combined with something that DOES
// land back on the grid (e.g. barbellIncrementHalf = 2 * smallestPlateHalf).
export function kgToHalfRaw(kg: number): number {
  return kg * 2;
}

export function halfToKg(half: number): number {
  return half / 2;
}

// Round-half-up to the nearest multiple of `incrementHalf` (also in half-kg
// units). This is THE single shared rounding function — every main-lift
// weight, warm-up and accessory load goes through this, so "round half up"
// behaves identically everywhere in the engine.
export function roundToIncrement(half: number, incrementHalf: number): number {
  if (incrementHalf <= 0) return half;
  return Math.floor(half / incrementHalf + 0.5) * incrementHalf;
}

export function ceilToIncrement(half: number, incrementHalf: number): number {
  if (incrementHalf <= 0) return half;
  return Math.ceil(half / incrementHalf) * incrementHalf;
}

export function floorToIncrement(half: number, incrementHalf: number): number {
  if (incrementHalf <= 0) return half;
  return Math.floor(half / incrementHalf) * incrementHalf;
}

// Shared display formatter — "1 unit = 0.5kg" so a value is either a whole
// kg or ends in .5; never show more precision than that.
export function formatKg(half: number): string {
  const kg = halfToKg(half);
  return Number.isInteger(kg) ? String(kg) : kg.toFixed(1);
}

export function isMultipleOf(half: number, incrementHalf: number): boolean {
  if (incrementHalf <= 0) return true;
  return half % incrementHalf === 0;
}

// Percentage of a max, in half-kg units, rounded to the nearest barbell
// increment. `pctTimes1000` keeps percentages as integers (74% -> 74000, or
// 73.7% -> 73700) so this function itself never touches floating point
// percentages either — only the final kg conversion uses division, and only
// to round.
export function pctOfMaxHalf(maxHalf: number, pctPercent: number, incrementHalf: number): number {
  const raw = (maxHalf * pctPercent) / 100;
  return roundToIncrement(raw, incrementHalf);
}

// Actual percentage, weight ÷ max, to one decimal place (e.g. "73.7").
export function actualPercent(weightHalf: number, maxHalf: number): number {
  if (maxHalf <= 0) return 0;
  return Math.round(((weightHalf / maxHalf) * 100) * 10) / 10;
}

// impliedMaxReps = 30 * (1/p - 1), with p = weight/max (0 when p >= 1).
// estimatedRIR = impliedMaxReps - targetReps.
export function estimatedRir(weightHalf: number, maxHalf: number, targetReps: number): number {
  if (maxHalf <= 0) return 0;
  const p = weightHalf / maxHalf;
  const impliedMaxReps = p >= 1 ? 0 : 30 * (1 / p - 1);
  return Math.round((impliedMaxReps - targetReps) * 10) / 10;
}

export type RirStatus = "green" | "amber" | "red";

export function rirStatus(estRir: number): RirStatus {
  if (estRir >= 1) return "green";
  if (estRir >= 0) return "amber";
  return "red";
}

// Epley e1RM, rounded to the nearest 0.5 kg (half-kg unit), per the spec's
// "convert a rep max" rule. Inputs are kg/reps (not yet half-kg units) since
// this runs on raw user input.
export function epley1RM(weightKg: number, reps: number): number {
  const e1rm = weightKg * (1 + reps / 30);
  return Math.round(e1rm * 2) / 2;
}
