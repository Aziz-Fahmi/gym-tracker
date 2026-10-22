import { safeSetItem } from "./safeStorage";

// Shared by Home's weekly-goal toast, the GoalNudge screen it opens into, and
// Profile's WeeklyGoalRing — one localStorage key/default so all three agree
// on what the goal actually is.
const WEEKLY_GOAL_KEY = "gym-tracker-weekly-goal";
const MIN_GOAL = 1;
const MAX_GOAL = 7;

export function getWeeklyGoal(): number {
  const raw = Number(localStorage.getItem(WEEKLY_GOAL_KEY));
  return raw >= MIN_GOAL && raw <= MAX_GOAL ? raw : 4;
}

export function startOfWeek(d: Date): Date {
  const offset = (d.getDay() + 6) % 7; // Monday-first
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - offset);
}

// Whether the user has opted out of the weekly-goal nudge toast entirely
// (Parameters > Notifications), or snoozed it until tomorrow from the
// GoalNudge screen. Both are plain localStorage flags, not server state —
// this is a lightweight per-device UI preference, not account data.
const ENABLED_KEY = "gym-tracker-goal-toast-enabled";
const HIDDEN_UNTIL_KEY = "gym-tracker-goal-toast-hidden-until";

export function isGoalNudgeEnabled(): boolean {
  return localStorage.getItem(ENABLED_KEY) !== "false";
}

export function setGoalNudgeEnabled(enabled: boolean) {
  safeSetItem(ENABLED_KEY, String(enabled));
  if (enabled) localStorage.removeItem(HIDDEN_UNTIL_KEY);
}

export function getGoalNudgeHiddenUntil(): Date | null {
  const raw = localStorage.getItem(HIDDEN_UNTIL_KEY);
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function hideGoalNudgeUntilTomorrow() {
  const tomorrow = new Date();
  tomorrow.setHours(24, 0, 0, 0);
  safeSetItem(HIDDEN_UNTIL_KEY, tomorrow.toISOString());
}

export function clearGoalNudgeHiddenUntil() {
  localStorage.removeItem(HIDDEN_UNTIL_KEY);
}

export function shouldShowGoalNudge(): boolean {
  if (!isGoalNudgeEnabled()) return false;
  const hiddenUntil = getGoalNudgeHiddenUntil();
  if (hiddenUntil && new Date() < hiddenUntil) return false;
  return true;
}
