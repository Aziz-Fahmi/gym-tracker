// Generic sessionStorage-backed draft, for pages/components whose in-progress
// state needs to survive a real route change and back (e.g. tapping "View in
// library" on an exercise mid-pick) — those are full unmount/remounts, so
// plain useState loses everything. Same pattern WorkoutBuilderPage already
// used for its own plan; pulled out here so other pages (CreateRoutine,
// ExercisePicker) can reuse it instead of re-rolling it.
const PREFIX = "gt-draft:";

export function saveDraft<T>(key: string, data: T) {
  try {
    sessionStorage.setItem(PREFIX + key, JSON.stringify(data));
  } catch {
    // storage unavailable — the draft just won't survive the round-trip
  }
}

export function loadDraft<T>(key: string): T | null {
  try {
    const raw = sessionStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function clearDraft(key: string) {
  try {
    sessionStorage.removeItem(PREFIX + key);
  } catch {
    // ignore
  }
}
