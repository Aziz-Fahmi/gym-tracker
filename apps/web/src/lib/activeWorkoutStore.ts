import { useEffect } from "react";
import { useSyncExternalStore } from "react";
import { listActivityLogs, listSessions, ActivityLogDto, SessionDto } from "../api";

// Shared cache for "is anything in progress right now" — read by both
// useActiveWorkoutBar() (used on ~28 pages, just to reserve bottom padding)
// and FloatingWorkoutBar (mounted globally, re-checks on every navigation).
// Before this, each of those fired its OWN listSessions()+listActivityLogs()
// pair independently, so a single tap to a new page could trigger 3-4
// duplicate round trips for the exact same two endpoints at once. Every
// caller now shares one in-flight request and one cached result instead.
interface ActiveWorkoutState {
  sessions: SessionDto[];
  activityLogs: ActivityLogDto[];
}

let state: ActiveWorkoutState = { sessions: [], activityLogs: [] };
let inFlight: Promise<void> | null = null;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((l) => l());
}

export function refreshActiveWorkout(): Promise<void> {
  if (inFlight) return inFlight;
  inFlight = Promise.all([listSessions(), listActivityLogs()])
    .then(([sessions, activityLogs]) => {
      state = { sessions, activityLogs };
      notify();
    })
    .catch(() => {
      // best-effort — callers just keep whatever was last cached
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

function getSnapshot(): ActiveWorkoutState {
  return state;
}

function subscribe(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);
  return () => listeners.delete(onStoreChange);
}

// Triggers a refresh on mount/dep-change and subscribes to the shared
// result — callers that only need the raw sessions/activityLogs (rather
// than the derived "is anything active" boolean below) can use this too.
export function useActiveWorkoutState(): ActiveWorkoutState {
  useEffect(() => {
    refreshActiveWorkout();
  }, []);
  return useSyncExternalStore(subscribe, getSnapshot);
}
