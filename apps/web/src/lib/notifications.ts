import { safeSetItem } from "./safeStorage";

// Swipe-to-delete on a Followers row only hides it from this device's
// Notifications list — the Follow relationship itself is untouched, same
// "local preference, not server state" trade-off as the last-seen marker
// above. Second device still sees it; that's fine, it's just a dismissal.
const DISMISSED_KEY = "gym-tracker-followers-dismissed";

export function getDismissedFollowerIds(): Set<string> {
  const raw = localStorage.getItem(DISMISSED_KEY);
  if (!raw) return new Set();
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed) : new Set();
  } catch {
    return new Set();
  }
}

export function dismissFollowerEntry(id: string) {
  const ids = getDismissedFollowerIds();
  ids.add(id);
  safeSetItem(DISMISSED_KEY, JSON.stringify([...ids]));
}

// Per-device "last seen" marker for the follower list — lets the bell badge
// count only followers that arrived since the user last opened Notifications,
// the same local-preference pattern as weeklyGoal.ts's nudge dismissal. Not
// server state: a second device just sees everything as unseen once, which is
// harmless.
const LAST_SEEN_KEY = "gym-tracker-followers-last-seen";

export function getFollowersLastSeen(): Date {
  const raw = localStorage.getItem(LAST_SEEN_KEY);
  if (!raw) return new Date(0);
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? new Date(0) : d;
}

export function markFollowersSeen() {
  safeSetItem(LAST_SEEN_KEY, new Date().toISOString());
}
