import { safeSetItem } from "./safeStorage";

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
