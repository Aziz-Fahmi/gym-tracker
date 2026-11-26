import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { Check, Trash } from "@phosphor-icons/react";
import { ActivityLogDto, deleteActivityLog, deleteSession, EntryDto, getExerciseRestDefaults, patchSet, SessionDto, SetLogDto } from "../api";
import { getWorkoutName } from "../lib/workoutActions";
import { refreshActiveWorkout, useActiveWorkoutState } from "../lib/activeWorkoutStore";
import { useConfirm } from "./ConfirmDialog";
import { toDisplayWeight, useUserUnits, WeightUnit } from "../lib/units";
import { playRestEndSound } from "../lib/sound";
import { showRestEndNotification } from "../lib/workoutNotification";
import { scheduleRestEndPush, cancelRestEndPush } from "../lib/pushNotifications";
import { DEFAULT_WORKOUT_SETTINGS, WorkoutSettings } from "./WorkoutSettingsSheet";

// Last-resort fallback only — real rest durations come from the exercise's
// own remembered default (getExerciseRestDefaults) or the user's standing
// default rest setting (see getWorkoutSettings below), same precedence
// ActiveSession.tsx's own startRest() uses. This only matters if both of
// those are somehow unavailable.
const DEFAULT_REST_SECONDS = 120;

// Routes that don't render Nav.tsx's bottom tab pill (settings and every
// sub-page under it, admin pages, routine/exercise editors, pickers, public
// profile/routine views, etc.) — see the `hasNav` check below. Kept as path
// PREFIXES rather than one-entry-per-page since "/settings" alone covers
// a dozen sub-routes (account, theme, data, admin/*, ...).
const NO_NAV_PATH_PREFIXES = [
  "/settings",
  "/u/",
  "/routine/",
  "/routines/",
  "/goal-nudge",
  "/friends",
  "/notifications",
  "/workout/generate",
  "/workout/block",
  "/workout/library/pick",
  "/workout/builder",
  "/activities/pick",
];

// Mirrors ActiveSession.tsx's settingsStorageKey/DEFAULT_WORKOUT_SETTINGS
// read exactly — this bar is a separate, globally-mounted component with no
// access to that page's state, so it re-reads the same localStorage key
// rather than duplicating a second source of truth for the default.
function getWorkoutSettings(): WorkoutSettings {
  try {
    const raw = localStorage.getItem("gym-tracker-workout-settings");
    return raw ? { ...DEFAULT_WORKOUT_SETTINGS, ...JSON.parse(raw) } : DEFAULT_WORKOUT_SETTINGS;
  } catch {
    return DEFAULT_WORKOUT_SETTINGS;
  }
}

// Same superset-collapsing rule as ActiveSession.tsx's restOwnerId — a
// shared rest timer is always attributed to the LAST exercise in the group.
function groupOwnerEntryId(session: SessionDto, entryId: string): string {
  const entry = session.entries.find((e) => e.id === entryId);
  if (!entry?.supersetGroup) return entryId;
  const group = session.entries
    .filter((e) => e.supersetGroup === entry.supersetGroup)
    .sort((a, b) => a.orderIndex - b.orderIndex || a.id.localeCompare(b.id));
  return group[group.length - 1]?.id ?? entryId;
}

// The first undone set anywhere in the workout, in entry order — used both
// for the plain elapsed-time bar's "Next: X" subline, and (below) to find
// what to offer once an entire exercise's own superset group is finished.
function findNextSetAnywhere(session: SessionDto): { entry: EntryDto; set: SetLogDto; setPos: number } | null {
  const sorted = [...session.entries].sort((a, b) => a.orderIndex - b.orderIndex);
  for (const entry of sorted) {
    const nextSet = entry.sets.find((s) => !s.isDone);
    if (!nextSet) continue;
    const setPos = entry.sets.findIndex((s) => s.id === nextSet.id) + 1;
    return { entry, set: nextSet, setPos };
  }
  return null;
}

function formatSetMeta(entry: EntryDto, set: SetLogDto, setPos: number, weightUnit: WeightUnit): string {
  return entry.exercise.isTimed
    ? `Set ${setPos}/${entry.sets.length} · ${formatElapsed(set.reps)}`
    : `Set ${setPos}/${entry.sets.length} · ${toDisplayWeight(set.weight, weightUnit)}${weightUnit} × ${set.reps}`;
}

// The next set to do is the first undone set on the first entry (in order)
// that still has one — shown with its position and target so the bar is
// useful the instant a workout starts, not just once a rest timer kicks in.
function getNextSetInfo(session: SessionDto, weightUnit: WeightUnit): { exerciseName: string; meta: string } | null {
  const next = findNextSetAnywhere(session);
  if (!next) return null;
  return { exerciseName: next.entry.exercise.name, meta: formatSetMeta(next.entry, next.set, next.setPos, weightUnit) };
}

type Active = { kind: "session"; session: SessionDto } | { kind: "activity"; log: ActivityLogDto };

// Ported from the design handoff's `fb` (floating bar) — Gym Tracker
// App.dc.html ~L655-660: a pill with inset side margins (not full-bleed),
// a glowing accent dot, title + live time, "Next: X" subline, and a circular
// trash/discard button — floating just above the tab bar.
export function FloatingWorkoutBar() {
  const location = useLocation();
  const navigate = useNavigate();
  const { confirm, dialog } = useConfirm();
  const { weightUnit } = useUserUnits();
  const [active, setActive] = useState<Active | null>(null);
  const [now, setNow] = useState(Date.now());

  // Re-check on every navigation so starting/finishing a workout or a
  // standalone activity elsewhere in the app is picked up without a store.
  // The actual fetch is shared (activeWorkoutStore) with useActiveWorkoutBar
  // — used on ~28 pages — so this no longer fires its own duplicate
  // listSessions()/listActivityLogs() pair on top of every one of those.
  const { sessions, activityLogs } = useActiveWorkoutState();
  useEffect(() => {
    refreshActiveWorkout();
  }, [location.pathname]);
  useEffect(() => {
    const session = sessions.find((s) => s.status === "in_progress");
    if (session) {
      setActive({ kind: "session", session });
      return;
    }
    // Only a standalone activity (not one attached to a workout, which is
    // already covered by that workout's own session bar) counts here.
    const log = activityLogs.find((l) => l.status === "in_progress" && !l.sessionId);
    setActive(log ? { kind: "activity", log } : null);
  }, [sessions, activityLogs]);

  useEffect(() => {
    if (!active) return;
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [active]);

  // ActiveSession.tsx persists its rest timers to sessionStorage keyed by
  // session id (so they survive navigating away and back within the same
  // tab — see that file's `restStorageKey` comment for why sessionStorage
  // rather than localStorage). This bar is a separate, globally-mounted
  // component, so it reads the same key to know whether to show the
  // "Resting · Exercise" state instead of the plain workout-elapsed state,
  // matching the design's `fb.resting` variant (Gym Tracker App.dc.html
  // ~L655-660) — same-tab writes don't fire a `storage` event, so this
  // re-reads on every `now` tick rather than listening for one.
  let resting: {
    ownerEntryId: string;
    remainingSeconds: number;
    fractionLeft: number;
    nextSetExerciseName: string | null;
    nextSetMeta: string | null;
  } | null = null;
  // Populated once the timer hits 0 and a real "complete this set, restart
  // the timer" action is possible without opening the full session — the
  // whole point being the user doesn't have to tap into the interface just
  // to log the next set and keep resting.
  let justEndedAction: { ownerEntryId: string; setId: string; exerciseId: string; exerciseName: string; meta: string } | null = null;
  // Set whenever a timer ended but no quick-complete action applies (the
  // next set is timed) — without this, the bar fell all the way back to the
  // plain elapsed-time layout (tiny dot instead of the 40px ring) the moment
  // a timer hit 0, which read as the whole bar visibly shrinking.
  let endedButInactive: { nextSetExerciseName: string | null; nextSetMeta: string | null } | null = null;
  if (active?.kind === "session") {
    try {
      const raw = sessionStorage.getItem(`gym-tracker-rest-timers-${active.session.id}`);
      const timers: Record<string, { endsAt: number; remaining: number; paused: boolean }> = raw ? JSON.parse(raw) : {};
      let best: { entryId: string; remainingSeconds: number; durationSeconds: number } | null = null;
      let mostRecentlyEnded: { entryId: string; endsAt: number } | null = null;
      for (const [entryId, t] of Object.entries(timers)) {
        if (t.paused) continue;
        const remainingSeconds = Math.max(0, Math.ceil((t.endsAt - now) / 1000));
        if (remainingSeconds <= 0) {
          if (!mostRecentlyEnded || t.endsAt > mostRecentlyEnded.endsAt) mostRecentlyEnded = { entryId, endsAt: t.endsAt };
          continue;
        }
        if (!best || remainingSeconds > best.remainingSeconds) best = { entryId, remainingSeconds, durationSeconds: t.remaining };
      }
      const ownerEntryId = best?.entryId ?? mostRecentlyEnded?.entryId;
      if (ownerEntryId) {
        const entry = active.session.entries.find((e) => e.id === ownerEntryId);
        // The rest timer is keyed to the LAST exercise of a superset (see
        // ActiveSession's `restOwnerId`), so the "next set" shown here is
        // whichever member of that group still has an unfinished set, not
        // necessarily this entry's own.
        const groupEntries = entry?.supersetGroup
          ? active.session.entries.filter((e) => e.supersetGroup === entry.supersetGroup).sort((a, b) => a.orderIndex - b.orderIndex)
          : entry
            ? [entry]
            : [];
        let nextSetExerciseName: string | null = null;
        let nextSetMeta: string | null = null;
        for (const ge of groupEntries) {
          const nextSet = ge.sets.find((s) => !s.isDone);
          if (nextSet) {
            const setPos = ge.sets.findIndex((s) => s.id === nextSet.id) + 1;
            nextSetExerciseName = ge.exercise.name;
            nextSetMeta = formatSetMeta(ge, nextSet, setPos, weightUnit);
            if (best) break;
            // Only offer the quick-complete action for a plain (non-timed)
            // set — a timed set needs its own stopwatch run, which isn't
            // something this bar can drive without opening the real page.
            // ownerEntryId is already this group's own rest-owner here.
            if (!ge.exercise.isTimed) {
              justEndedAction = { ownerEntryId, setId: nextSet.id, exerciseId: ge.exerciseId, exerciseName: nextSetExerciseName, meta: nextSetMeta };
            }
            break;
          }
        }
        // The group above only covers the resting entry's own superset —
        // once every exercise IN that group is finished (the common case:
        // a plain, non-superset exercise just had its last set logged),
        // nothing in the loop above ever matches and the bar showed no
        // "next set" at all. Fall back to the first undone set anywhere in
        // the workout so finishing one exercise correctly surfaces the
        // start of the next one — and, since that's a DIFFERENT exercise
        // (possibly its own superset), re-derive its own rest-owner entry
        // rather than reusing the just-finished exercise's: completing this
        // quick action rests according to the exercise being moved INTO.
        if (!nextSetExerciseName) {
          const globalNext = findNextSetAnywhere(active.session);
          if (globalNext) {
            nextSetExerciseName = globalNext.entry.exercise.name;
            nextSetMeta = formatSetMeta(globalNext.entry, globalNext.set, globalNext.setPos, weightUnit);
            if (!best && !globalNext.entry.exercise.isTimed) {
              justEndedAction = {
                ownerEntryId: groupOwnerEntryId(active.session, globalNext.entry.id),
                setId: globalNext.set.id,
                exerciseId: globalNext.entry.exerciseId,
                exerciseName: nextSetExerciseName,
                meta: nextSetMeta,
              };
            }
          }
        }
        if (best) {
          resting = {
            ownerEntryId,
            remainingSeconds: best.remainingSeconds,
            fractionLeft: best.remainingSeconds / Math.max(1, best.durationSeconds),
            nextSetExerciseName,
            nextSetMeta,
          };
        } else if (mostRecentlyEnded && !justEndedAction) {
          endedButInactive = { nextSetExerciseName, nextSetMeta };
        }
      }
    } catch {
      // malformed/missing storage — just fall back to the non-resting bar
    }
  }

  // ActiveSession.tsx's own rest-end sound/notification only fires while
  // that page is actually mounted — which it isn't whenever this bar is the
  // thing showing the countdown (any other page). Mirrors that same
  // once-per-end edge detection here so leaving the live workout page
  // doesn't silently lose the alert. Guarded to skip entirely while ON the
  // session page so the two don't both fire for the same rest ending.
  const prevRestingOwnerRef = useRef<string | null>(null);
  useEffect(() => {
    if (active?.kind !== "session") return;
    const onSessionPage = location.pathname === `/session/${active.session.id}`;
    if (resting) {
      prevRestingOwnerRef.current = resting.ownerEntryId;
    } else if (!onSessionPage && prevRestingOwnerRef.current && (justEndedAction || endedButInactive)) {
      playRestEndSound();
      showRestEndNotification(justEndedAction?.exerciseName ?? endedButInactive?.nextSetExerciseName ?? undefined);
      prevRestingOwnerRef.current = null;
    }
  });

  async function handleCompleteAndRestart() {
    if (!active || active.kind !== "session" || !justEndedAction) return;
    const sessionId = active.session.id;
    try {
      // Fetched fresh right here rather than cached from mount — this bar
      // stays mounted for the whole session, so a cached copy went stale the
      // moment the user edited an exercise's rest time from the session page
      // itself (e.g. 2 min default → 45s), and every quick-restart from here
      // kept using the old value for the rest of the session.
      let seconds = getWorkoutSettings().defaultRestSeconds;
      try {
        const defaults = await getExerciseRestDefaults();
        if (defaults[justEndedAction.exerciseId] != null) seconds = defaults[justEndedAction.exerciseId];
      } catch {
        // network hiccup — fall back to the user's standing default above
        // rather than blocking the quick-complete action entirely.
      }
      await patchSet(justEndedAction.setId, { isDone: true });
      const raw = sessionStorage.getItem(`gym-tracker-rest-timers-${sessionId}`);
      const timers: Record<string, { endsAt: number; remaining: number; paused: boolean }> = raw ? JSON.parse(raw) : {};
      timers[justEndedAction.ownerEntryId] = { endsAt: Date.now() + seconds * 1000, remaining: seconds, paused: false };
      sessionStorage.setItem(`gym-tracker-rest-timers-${sessionId}`, JSON.stringify(timers));
      // Re-schedule the server-side push for the new countdown — without
      // this, restarting rest from the bar left no alert behind for the
      // phone to fire if it's locked/closed before this timer ends too.
      scheduleRestEndPush(justEndedAction.ownerEntryId, seconds, justEndedAction.exerciseName);
      // Patch the local copy directly rather than refetching — this bar
      // doesn't own the session, it's just displaying it, and a full
      // `listSessions()` round trip would show a stale "set still pending"
      // state for a moment right after the tap.
      setActive({
        kind: "session",
        session: {
          ...active.session,
          entries: active.session.entries.map((e) =>
            e.id === justEndedAction!.ownerEntryId || e.sets.some((s) => s.id === justEndedAction!.setId)
              ? { ...e, sets: e.sets.map((s) => (s.id === justEndedAction!.setId ? { ...s, isDone: true } : s)) }
              : e
          ),
        },
      });
      setNow(Date.now());
    } catch (e) {
      console.error("Quick-complete set failed", e);
    }
  }

  function handleSkipRest() {
    if (!active || active.kind !== "session" || !resting) return;
    const ownerEntryId = resting.ownerEntryId;
    try {
      const raw = sessionStorage.getItem(`gym-tracker-rest-timers-${active.session.id}`);
      const timers: Record<string, { endsAt: number; remaining: number; paused: boolean }> = raw ? JSON.parse(raw) : {};
      // Set it to "just expired" rather than deleting it outright — deleting
      // left no timer entry for `mostRecentlyEnded` to find, so the bar fell
      // straight back to its plain elapsed-time state instead of surfacing
      // the complete-set checkmark the way a timer running out naturally does.
      const existing = timers[ownerEntryId];
      timers[ownerEntryId] = { endsAt: Date.now(), remaining: existing?.remaining ?? DEFAULT_REST_SECONDS, paused: false };
      sessionStorage.setItem(`gym-tracker-rest-timers-${active.session.id}`, JSON.stringify(timers));
      // The push notification scheduled when this rest started is no longer
      // wanted — without cancelling it, skipping still left a stale "rest's
      // over" alert queued for the original (now-abandoned) end time.
      cancelRestEndPush(ownerEntryId);
      setNow(Date.now());
    } catch (e) {
      console.error("Skip rest failed", e);
    }
  }

  async function handleDiscard() {
    if (!active) return;
    const name = active.kind === "session" ? getWorkoutName(active.session) : active.log.activity.name;
    const ok = await confirm(`Are you sure you want to discard "${name}"? This can't be undone.`);
    if (!ok) return;
    try {
      // Cancel every pending rest-end push for this session first — without
      // this, discarding mid-rest still left the "rest's over" alert queued
      // server-side for a workout that no longer exists, so it reached the
      // phone anyway.
      if (active.kind === "session") {
        try {
          const raw = sessionStorage.getItem(`gym-tracker-rest-timers-${active.session.id}`);
          const timers: Record<string, unknown> = raw ? JSON.parse(raw) : {};
          Object.keys(timers).forEach((ownerId) => cancelRestEndPush(ownerId));
        } catch {
          // best-effort — a missed cancel here isn't worth blocking the discard
        }
        await deleteSession(active.session.id);
      } else {
        await deleteActivityLog(active.log.id);
      }
      setActive(null);
    } catch {
      // swallow — the bar will simply re-check and reappear on next navigation
    }
  }

  if (!active) return null;

  const id = active.kind === "session" ? active.session.id : active.log.id;
  const targetPath = active.kind === "session" ? `/session/${id}` : `/activity/${id}`;
  if (location.pathname === targetPath) return null;

  // Nav.tsx's bottom pill only renders on the main tab pages — every settings
  // sub-page, admin page, routine editor, etc. has no bottom nav to float
  // above. On those pages this bar used to still sit at the Nav-clearing
  // height (bottom-[86px]), leaving a dead gap below it and covering actual
  // page content that would otherwise occupy that space. Drop it down to
  // where Nav's own pill would sit instead, on pages that don't have one.
  const hasNav = !NO_NAV_PATH_PREFIXES.some((p) => location.pathname.startsWith(p));

  const startedAt = active.kind === "session" ? active.session.date : active.log.date;
  const elapsedSeconds = Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000));
  const ringOffset = resting ? (100 - Math.max(0, Math.min(1, resting.fractionLeft)) * 100).toFixed(1) : "0";
  // Resting (counting down or just-ended) gets its own 3-line layout — "Rest"
  // + the countdown together on one line, the exercise underneath, the set
  // number/weight×reps under that — instead of squeezing everything the
  // plain elapsed-workout bar uses (title+time, then one subtitle line)
  // into the same shape. Same padding and title/time text size in both
  // states though, so the bar doesn't visibly change size/weight depending
  // on which one is showing.
  const nextSetInfo = active.kind === "session" ? getNextSetInfo(active.session, weightUnit) : null;
  // Every set across the whole workout is checked off — surface a clear
  // "done, go finish" state instead of silently falling back to a bar with
  // no next-set subline (or a stale resting state), taking priority over
  // whatever the rest-timer storage still happens to say.
  const totalSetCount = active.kind === "session" ? active.session.entries.reduce((sum, e) => sum + e.sets.length, 0) : 0;
  const allSetsDone = active.kind === "session" && totalSetCount > 0 && !nextSetInfo;
  const isRestBar = !allSetsDone && (!!resting || !!justEndedAction || !!endedButInactive);

  const nextSetExerciseName = resting?.nextSetExerciseName ?? justEndedAction?.exerciseName ?? endedButInactive?.nextSetExerciseName ?? null;
  const nextSetMeta = resting?.nextSetMeta ?? justEndedAction?.meta ?? endedButInactive?.nextSetMeta ?? null;

  // Portaled straight to <body>, same reason as Nav.tsx: this renders inside
  // #root (mounted globally in App.tsx), and #root carries a permanent
  // will-change: transform for the swipe-between-tabs gesture (see
  // SwipeTabNavigator) — which makes it a containing block for any
  // `position: fixed` descendant, pinning this bar to #root's box instead of
  // the viewport. Portaling out of #root entirely sidesteps that for good.
  return createPortal(
    <>
      {/* inset-x-4 (16px), matching Nav.tsx's own left-4/right-4 pill tab bar
          beneath it — this used to be inset-x-3 (12px), 4px narrower on each
          side than the nav bar it floats directly above. bottom-[86px]
          clears that pill on pages that render it; on pages that don't
          (see hasNav above) it drops to bottom-3.5, the same spot Nav's own
          pill would occupy, instead of floating over a dead gap and
          covering real content underneath. */}
      <div className={`fixed ${hasNav ? "bottom-[86px]" : "bottom-3.5"} inset-x-4 z-20 max-w-lg mx-auto`}>
        <div
          onClick={() => navigate(targetPath)}
          className="flex flex-col gap-0 cursor-pointer animate-gt-rise py-2.5 pl-5 pr-2 rounded-[20px]"
          style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-md)" }}
        >
          {/* The row carrying the action buttons (finish/complete/skip) and
              the discard button always sits level with the EXERCISE NAME —
              not the "Rest 1:23" line above it, and not centered against the
              whole 3-line block. "Rest 1:23" is its own standalone line on
              top, and the set/weight meta is its own standalone line
              underneath the name — matching how this looked before the
              rest-bar rework, which is what got misaligned. */}
          {isRestBar && (
            <div className="flex items-center gap-2 pr-1.5 leading-none">
              <span className="text-sm font-semibold leading-none" style={{ color: "var(--color-neutral-400)" }}>
                Rest
              </span>
              <span className="text-base font-mono tabular-nums leading-none" style={{ fontFamily: "var(--font-display)", color: "var(--color-accent)" }}>
                {resting ? formatElapsed(resting.remainingSeconds) : "0:00"}
              </span>
            </div>
          )}
          <div className="flex items-center gap-3">
            <div className="flex-1 min-w-0 flex items-center gap-2 pr-1.5">
              {allSetsDone ? (
                <>
                  <span className="w-2 h-2 rounded-full shrink-0 animate-gt-pulse-glow" style={{ background: "var(--neon)", boxShadow: "0 0 10px var(--neon)" }} />
                  <span className="text-base font-semibold truncate" style={{ color: "var(--color-text)" }}>
                    Workout complete
                  </span>
                </>
              ) : isRestBar ? (
                // leading-none clipped descenders here too (e.g. "Military"'s
                // "y") — same fix as nextSetMeta below.
                nextSetExerciseName && <span className="flex-1 min-w-0 text-sm font-semibold leading-snug truncate">{nextSetExerciseName}</span>
              ) : (
                <>
                  <span className="w-2 h-2 rounded-full shrink-0 animate-gt-pulse-glow" style={{ background: "var(--neon)", boxShadow: "0 0 10px var(--neon)" }} />
                  <span className="flex-1 min-w-0 text-base font-semibold truncate">
                    {active.kind === "session" ? getWorkoutName(active.session) : active.log.activity.name}
                  </span>
                  <span className="text-base font-mono tabular-nums shrink-0" style={{ fontFamily: "var(--font-display)", color: "var(--color-accent)" }}>
                    {formatElapsed(elapsedSeconds)}
                  </span>
                </>
              )}
            </div>
            {allSetsDone && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  navigate(targetPath);
                }}
                aria-label="Go finish workout"
                title="Finish workout"
                className="shrink-0 w-12 h-12 rounded-full flex items-center justify-center animate-gt-pulse-glow"
                style={{ background: "var(--neon)", color: "#0a0a0a" }}
              >
                <Check size={22} weight="bold" />
              </button>
            )}
            {justEndedAction && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  handleCompleteAndRestart();
                }}
                aria-label="Complete set and rest again"
                title="Complete set and rest again"
                className="shrink-0 w-12 h-12 rounded-full flex items-center justify-center animate-gt-pulse-glow"
                style={{ background: "var(--neon)", color: "#0a0a0a" }}
              >
                <Check size={22} weight="bold" />
              </button>
            )}
            {resting && (
              // Merges what used to be two separate controls — a decorative
              // progress ring and a standalone "Skip" pill — into one tappable
              // circle, winning back the width the pill used to take.
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  handleSkipRest();
                }}
                aria-label="Skip rest"
                title="Skip rest"
                className="relative w-12 h-12 shrink-0 rounded-full flex items-center justify-center"
              >
                <svg viewBox="0 0 48 48" className="absolute inset-0 w-full h-full" style={{ transform: "rotate(-90deg)" }}>
                  <circle cx="24" cy="24" r="20" style={{ fill: "none", stroke: "var(--color-neutral-800)", strokeWidth: 4 }} />
                  <circle
                    cx="24"
                    cy="24"
                    r="20"
                    pathLength={100}
                    strokeDasharray={100}
                    strokeDashoffset={ringOffset}
                    strokeLinecap="round"
                    style={{ fill: "none", stroke: "var(--color-accent)", strokeWidth: 4, transition: "stroke-dashoffset 1s linear" }}
                  />
                </svg>
                <span className="text-[11px] font-bold" style={{ color: "var(--color-accent)" }}>
                  Skip
                </span>
              </button>
            )}
            <button
              onClick={(e) => {
                e.stopPropagation();
                handleDiscard();
              }}
              aria-label="Discard"
              className="shrink-0 w-11 h-11 flex items-center justify-center rounded-full"
              style={{ background: "var(--color-neutral-900)", color: "var(--danger)" }}
            >
              <Trash size={18} />
            </button>
          </div>
          {isRestBar
            ? nextSetMeta && (
                // leading-none (line-height: 1) combined with truncate's
                // overflow:hidden was clipping descenders — "20kg"'s "g" lost
                // its lower hook. leading-snug gives just enough extra
                // line-height for descenders to render fully while staying
                // single-line via truncate.
                //
                // formatSetMeta always returns "Set X/Y · <target>" — split
                // on that separator so the target (the number that actually
                // matters mid-rest) reads as a bolder, accent-colored value
                // instead of blending into the dull "Set X/Y" position label.
                (() => {
                  const [position, ...rest] = nextSetMeta.split(" · ");
                  const detail = rest.join(" · ");
                  return (
                    <span className="text-xs leading-snug truncate pr-1.5" style={{ color: "var(--color-neutral-500)" }}>
                      {position}
                      {detail && (
                        <>
                          {" · "}
                          <span className="font-bold" style={{ color: "var(--color-accent)" }}>
                            {detail}
                          </span>
                        </>
                      )}
                    </span>
                  );
                })()
              )
            : !allSetsDone &&
              nextSetInfo && (
                <span className="text-xs leading-snug line-clamp-2 pr-1.5" style={{ color: "var(--color-neutral-500)" }}>
                  Next: {nextSetInfo.exerciseName} · {nextSetInfo.meta}
                </span>
              )}
        </div>
      </div>
      {dialog}
    </>,
    document.body
  );
}

function formatElapsed(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const mm = String(m).padStart(h > 0 ? 2 : 1, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
