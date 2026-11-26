import { useActiveWorkoutState } from "./activeWorkoutStore";

// Mirrors FloatingWorkoutBar's own in-progress detection, so a page can
// reserve bottom space for it instead of letting its fixed pill cover
// whatever full-width button happens to scroll into that same band (e.g.
// Profile's "Show all" workouts-history button sitting right under it).
// Shares its fetch with FloatingWorkoutBar via activeWorkoutStore — see that
// file for why this used to be its own independent listSessions()/
// listActivityLogs() pair.
export function useActiveWorkoutBar(): boolean {
  const { sessions, activityLogs } = useActiveWorkoutState();
  const hasSession = sessions.some((s) => s.status === "in_progress");
  const hasActivity = activityLogs.some((l) => l.status === "in_progress" && !l.sessionId);
  return hasSession || hasActivity;
}
