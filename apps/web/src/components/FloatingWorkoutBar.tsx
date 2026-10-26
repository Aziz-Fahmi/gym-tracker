import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Check, Trash } from "@phosphor-icons/react";
import { ActivityLogDto, deleteActivityLog, deleteSession, listActivityLogs, listSessions, patchSet, SessionDto } from "../api";
import { getWorkoutName } from "../lib/workoutActions";
import { useConfirm } from "./ConfirmDialog";
import { toDisplayWeight, useUserUnits, WeightUnit } from "../lib/units";
import { playRestEndSound } from "../lib/sound";
import { showRestEndNotification } from "../lib/workoutNotification";

const DEFAULT_REST_SECONDS = 120;

// The next set to do is the first undone set on the first entry (in order)
// that still has one — shown with its position and target so the bar is
// useful the instant a workout starts, not just once a rest timer kicks in.
function getNextSetInfo(session: SessionDto, weightUnit: WeightUnit): { exerciseName: string; meta: string } | null {
  const sorted = [...session.entries].sort((a, b) => a.orderIndex - b.orderIndex);
  for (const entry of sorted) {
    const nextSet = entry.sets.find((s) => !s.isDone);
    if (!nextSet) continue;
    const setPos = entry.sets.findIndex((s) => s.id === nextSet.id) + 1;
    const meta = entry.exercise.isTimed
      ? `Set ${setPos}/${entry.sets.length} · ${formatElapsed(nextSet.reps)}`
      : `Set ${setPos}/${entry.sets.length} · ${toDisplayWeight(nextSet.weight, weightUnit)}${weightUnit} × ${nextSet.reps}`;
    return { exerciseName: entry.exercise.name, meta };
  }
  return null;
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
  useEffect(() => {
    let cancelled = false;
    Promise.all([listSessions(), listActivityLogs()])
      .then(([sessions, logs]) => {
        if (cancelled) return;
        const session = sessions.find((s) => s.status === "in_progress");
        if (session) {
          setActive({ kind: "session", session });
          return;
        }
        // Only a standalone activity (not one attached to a workout, which
        // is already covered by that workout's own session bar) counts here.
        const log = logs.find((l) => l.status === "in_progress" && !l.sessionId);
        setActive(log ? { kind: "activity", log } : null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [location.pathname]);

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
  let justEndedAction: { ownerEntryId: string; setId: string; exerciseName: string; meta: string } | null = null;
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
            nextSetMeta = ge.exercise.isTimed
              ? `Set ${setPos}/${ge.sets.length} · ${formatElapsed(nextSet.reps)}`
              : `Set ${setPos}/${ge.sets.length} · ${toDisplayWeight(nextSet.weight, weightUnit)}${weightUnit} × ${nextSet.reps}`;
            if (best) break;
            // Only offer the quick-complete action for a plain (non-timed)
            // set — a timed set needs its own stopwatch run, which isn't
            // something this bar can drive without opening the real page.
            if (!ge.exercise.isTimed) justEndedAction = { ownerEntryId, setId: nextSet.id, exerciseName: nextSetExerciseName, meta: nextSetMeta };
            break;
          }
        }
        // The group above only covers the resting entry's own superset —
        // once every exercise IN that group is finished (the common case:
        // a plain, non-superset exercise just had its last set logged),
        // nothing in the loop above ever matches and the bar showed no
        // "next set" at all. Fall back to the first undone set anywhere in
        // the workout so finishing one exercise correctly surfaces the
        // start of the next one.
        if (!nextSetExerciseName) {
          const globalNext = getNextSetInfo(active.session, weightUnit);
          if (globalNext) {
            nextSetExerciseName = globalNext.exerciseName;
            nextSetMeta = globalNext.meta;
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
        } else if (mostRecentlyEnded) {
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
      await patchSet(justEndedAction.setId, { isDone: true });
      const raw = sessionStorage.getItem(`gym-tracker-rest-timers-${sessionId}`);
      const timers: Record<string, { endsAt: number; remaining: number; paused: boolean }> = raw ? JSON.parse(raw) : {};
      timers[justEndedAction.ownerEntryId] = { endsAt: Date.now() + DEFAULT_REST_SECONDS * 1000, remaining: DEFAULT_REST_SECONDS, paused: false };
      sessionStorage.setItem(`gym-tracker-rest-timers-${sessionId}`, JSON.stringify(timers));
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
      if (active.kind === "session") await deleteSession(active.session.id);
      else await deleteActivityLog(active.log.id);
      setActive(null);
    } catch {
      // swallow — the bar will simply re-check and reappear on next navigation
    }
  }

  if (!active) return null;

  const id = active.kind === "session" ? active.session.id : active.log.id;
  const targetPath = active.kind === "session" ? `/session/${id}` : `/activity/${id}`;
  if (location.pathname === targetPath) return null;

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

  return (
    <>
      <div className="fixed bottom-[86px] inset-x-3 z-20 max-w-lg mx-auto">
        <div
          onClick={() => navigate(targetPath)}
          className="flex items-center gap-3 cursor-pointer animate-gt-rise py-2.5 pl-5 pr-2 rounded-[20px]"
          style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-md)" }}
        >
          {allSetsDone ? (
            <div className="flex-1 min-w-0 flex items-center gap-2 pr-1.5">
              <span className="w-2 h-2 rounded-full shrink-0 animate-gt-pulse-glow" style={{ background: "var(--neon)", boxShadow: "0 0 10px var(--neon)" }} />
              <span className="text-base font-semibold" style={{ color: "var(--color-text)" }}>
                Workout complete
              </span>
            </div>
          ) : isRestBar ? (
            // Three lines: "Rest 1:23", then the exercise name, then the
            // set/weight×reps meta underneath it — kept separate (rather
            // than sharing a line) so the meta reads clearly on its own
            // instead of getting truncated away behind a long exercise name.
            <div className="flex-1 min-w-0 flex flex-col gap-0.5 pr-1.5">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold" style={{ color: "var(--color-neutral-400)" }}>
                  Rest
                </span>
                <span className="text-base font-mono tabular-nums" style={{ fontFamily: "var(--font-display)", color: "var(--color-accent)" }}>
                  {resting ? formatElapsed(resting.remainingSeconds) : "0:00"}
                </span>
              </div>
              {(resting?.nextSetExerciseName ?? justEndedAction?.exerciseName ?? endedButInactive?.nextSetExerciseName) && (
                <span className="text-sm font-semibold leading-snug truncate">
                  {resting?.nextSetExerciseName ?? justEndedAction?.exerciseName ?? endedButInactive?.nextSetExerciseName}
                </span>
              )}
              {(resting?.nextSetMeta ?? justEndedAction?.meta ?? endedButInactive?.nextSetMeta) && (
                <span className="text-xs leading-snug truncate" style={{ color: "var(--color-neutral-500)" }}>
                  {resting?.nextSetMeta ?? justEndedAction?.meta ?? endedButInactive?.nextSetMeta}
                </span>
              )}
            </div>
          ) : (
            <>
              <span className="w-2 h-2 rounded-full shrink-0 animate-gt-pulse-glow" style={{ background: "var(--neon)", boxShadow: "0 0 10px var(--neon)" }} />
              <div className="flex-1 min-w-0 flex flex-col gap-0.5 py-0.5 pr-1.5">
                <div className="flex items-baseline gap-2">
                  {/* Single line, truncated — letting a long exercise name wrap
                      to a 2nd line grew this row taller than the icon next to
                      it, which stays vertically centered against the WHOLE row
                      (title + subtitle) and so drifted away from the time
                      digits it's meant to sit level with. A fixed one-line
                      height keeps that center point constant regardless of
                      name length. */}
                  <span className="flex-1 min-w-0 text-base font-semibold leading-snug truncate">
                    {active.kind === "session" ? getWorkoutName(active.session) : active.log.activity.name}
                  </span>
                  <span className="text-base font-mono tabular-nums shrink-0" style={{ fontFamily: "var(--font-display)", color: "var(--color-accent)" }}>
                    {formatElapsed(elapsedSeconds)}
                  </span>
                </div>
                {nextSetInfo && (
                  <span className="text-xs leading-snug line-clamp-2" style={{ color: "var(--color-neutral-500)" }}>
                    Next: {nextSetInfo.exerciseName} · {nextSetInfo.meta}
                  </span>
                )}
              </div>
            </>
          )}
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
              className="self-center shrink-0 w-12 h-12 rounded-full flex items-center justify-center animate-gt-pulse-glow"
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
              className="self-center relative w-12 h-12 shrink-0 rounded-full flex items-center justify-center"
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
      </div>
      {dialog}
    </>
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
