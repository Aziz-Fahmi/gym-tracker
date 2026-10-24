import { safeSetItem } from "./safeStorage";

// Per-device custom max for a roulette-style scroll picker (NumberWheelPicker
// and its hand-rolled siblings RestDurationPicker/ActivityDurationPicker).
// Keyed by a caller-chosen `id` identifying the *kind* of roulette (e.g.
// "reps-low", "weight-kg") so the same preference applies everywhere that
// kind of value is edited, without touching every other roulette in the app.
const STORAGE_PREFIX = "gym-tracker-roulette-max:";

export function getRouletteMaxOverride(id: string): number | null {
  const raw = localStorage.getItem(STORAGE_PREFIX + id);
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function setRouletteMaxOverride(id: string, value: number) {
  safeSetItem(STORAGE_PREFIX + id, String(value));
}
