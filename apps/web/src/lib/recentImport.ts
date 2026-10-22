// Tracks which exercises/activities the most recent CSV import created, so
// the library views can show a "New" tag on them. Pure convenience — if
// localStorage is unavailable for any reason, the tags just don't show.

const KEY = "gym-tracker:recent-import";
const TTL_MS = 24 * 60 * 60 * 1000; // tags fade a day after the import, not just on next visit

interface RecentImport {
  exerciseIds: string[];
  activityIds: string[];
  importedAt: number;
}

export function recordRecentImport(exerciseIds: string[], activityIds: string[]): void {
  if (exerciseIds.length === 0 && activityIds.length === 0) return;
  try {
    const entry: RecentImport = { exerciseIds, activityIds, importedAt: Date.now() };
    localStorage.setItem(KEY, JSON.stringify(entry));
  } catch {
    // ignore — see file comment
  }
}

export function getRecentImportIds(): { exerciseIds: Set<string>; activityIds: Set<string> } {
  const empty = { exerciseIds: new Set<string>(), activityIds: new Set<string>() };
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return empty;
    const parsed: RecentImport = JSON.parse(raw);
    if (Date.now() - parsed.importedAt > TTL_MS) return empty;
    return { exerciseIds: new Set(parsed.exerciseIds), activityIds: new Set(parsed.activityIds) };
  } catch {
    return empty;
  }
}
