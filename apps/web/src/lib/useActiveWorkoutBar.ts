import { useEffect, useState } from "react";
import { listActivityLogs, listSessions } from "../api";

// Mirrors FloatingWorkoutBar's own in-progress detection, so a page can
// reserve bottom space for it instead of letting its fixed pill cover
// whatever full-width button happens to scroll into that same band (e.g.
// Profile's "Show all" workouts-history button sitting right under it).
export function useActiveWorkoutBar(): boolean {
  const [active, setActive] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listSessions(), listActivityLogs()])
      .then(([sessions, logs]) => {
        if (cancelled) return;
        const hasSession = sessions.some((s) => s.status === "in_progress");
        const hasActivity = logs.some((l) => l.status === "in_progress" && !l.sessionId);
        setActive(hasSession || hasActivity);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  return active;
}
