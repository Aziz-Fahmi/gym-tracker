// Server-side glue for the 4-Day Powerlifting Split — "store inputs, derive
// outputs" means a PowerSplitBlock row has no `weeks` column at all. Every
// read recomputes them from the stored plates/maxes/overrides/extension
// count via the pure engine in packages/shared/src/powerSplit. Recomputing
// the same inputs always reproduces the same weeks (engine principle 1 and
// the "recompute is idempotent" invariant), so this is safe to call on
// every GET without a cache.
import {
  addExtensionWeek,
  applyAccessoryHolds,
  applyOverrides,
  Block as EngineBlock,
  BumpSettings,
  generateBlock,
  HeldAccessory,
  Maxes,
  Override,
  PlateSettings,
  Week,
} from "@gym-tracker/shared";

export interface PowerSplitBlockRow {
  id: string;
  blockNumber: number;
  schemaVersion: number;
  ruleSetVersion: number;
  plates: string;
  maxes: string;
  bumps: string;
  extensionWeeksTaken: number;
  overrides: string;
  lockedWeekNumbers: string;
  heldAccessories: string;
  version: number;
  startedAt: Date;
  closedAt: Date | null;
}

function maxHalfForLift(maxes: Maxes) {
  return (liftId: string | null): number | null => {
    if (liftId === "squat") return maxes.squatHalf;
    if (liftId === "bench") return maxes.benchHalf;
    if (liftId === "deadlift") return maxes.deadliftHalf;
    if (liftId === "ohp") return maxes.ohpHalf;
    return null;
  };
}

export function materializeWeeks(row: PowerSplitBlockRow): Week[] {
  const plates: PlateSettings = JSON.parse(row.plates);
  const maxes: Maxes = JSON.parse(row.maxes);
  const overrides: Override[] = JSON.parse(row.overrides);
  const lockedWeekNumbers: number[] = JSON.parse(row.lockedWeekNumbers);
  const heldAccessories: HeldAccessory[] = parseHeldAccessories(row);

  let weeks = generateBlock({ plates, maxes, overrides: [] }).weeks;
  for (let i = 0; i < row.extensionWeeksTaken; i++) {
    weeks = addExtensionWeek(weeks, { plates, maxes });
  }
  weeks = applyAccessoryHolds(weeks, heldAccessories);
  weeks = weeks.map((w) => (lockedWeekNumbers.includes(w.weekNumber) ? { ...w, locked: true } : w));
  weeks = applyOverrides(weeks, overrides, maxHalfForLift(maxes));
  return weeks;
}

export function parsePlates(row: PowerSplitBlockRow): PlateSettings {
  return JSON.parse(row.plates);
}
export function parseMaxes(row: PowerSplitBlockRow): Maxes {
  return JSON.parse(row.maxes);
}
export function parseBumps(row: PowerSplitBlockRow): BumpSettings {
  return JSON.parse(row.bumps);
}
export function parseOverrides(row: PowerSplitBlockRow): Override[] {
  return JSON.parse(row.overrides);
}
export function parseLockedWeeks(row: PowerSplitBlockRow): number[] {
  return JSON.parse(row.lockedWeekNumbers);
}
export function parseHeldAccessories(row: PowerSplitBlockRow): HeldAccessory[] {
  return JSON.parse(row.heldAccessories);
}

export function toClientBlock(row: PowerSplitBlockRow) {
  return {
    id: row.id,
    blockNumber: row.blockNumber,
    schemaVersion: row.schemaVersion,
    ruleSetVersion: row.ruleSetVersion,
    plates: parsePlates(row),
    maxes: parseMaxes(row),
    bumps: parseBumps(row),
    extensionWeeksTaken: row.extensionWeeksTaken,
    overrides: parseOverrides(row),
    lockedWeekNumbers: parseLockedWeeks(row),
    heldAccessories: parseHeldAccessories(row),
    version: row.version,
    startedAt: row.startedAt,
    closedAt: row.closedAt,
    weeks: materializeWeeks(row),
  };
}
