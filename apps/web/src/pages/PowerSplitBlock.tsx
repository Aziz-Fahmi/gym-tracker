import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowCounterClockwise, ArrowClockwise, ArrowUUpLeft, ArrowUUpRight, Barbell, CaretDown, CheckCircle, Flag, FileText, Lock, PencilSimple, Plus, Sliders } from "@phosphor-icons/react";
import type { Exercise } from "@gym-tracker/shared";
import { formatKg, rirStatus } from "@gym-tracker/shared";
import { BackButton } from "../components/BackButton";
import { CelebrationOverlay } from "../components/PRCelebration";
import { useConfirm } from "../components/ConfirmDialog";
import { EntityImage } from "../components/EntityImage";
import { AddExercisePortal, EditableExerciseCard, findCompletedSession, usePowerSplitDayEditor } from "../components/PowerSplitDayEditor";
import { Nav } from "../components/Nav";
import { PowerSplitStatusCard } from "../components/PowerSplitStatusCard";
import { ToggleRow } from "../components/ToggleRow";
import { saveReturnScroll } from "../lib/returnScroll";
import { saveDraft, loadDraft, clearDraft } from "../lib/pageDraft";
import {
  DISPLAY_TOGGLE_KEYS,
  hasCelebratedWeek,
  markWeekCelebrated,
  RIR_COLOR,
  roleForExercise,
  round1,
  setPersistedDay,
  setPersistedWeek,
  SPLIT_ROLE_STYLE,
  usePersistedToggle,
} from "../lib/powerSplitDisplay";
import { PowerSplitReference } from "../components/PowerSplitReference";
import {
  getExercises,
  getPowerSplitBlock,
  listSessions,
  PsBlock,
  PsDayId,
  PsExerciseBlock,
  redoPowerSplit,
  resetPowerSplitWeekOverride,
  SessionDto,
  undoPowerSplit,
} from "../api";
import { startPowerSplitDayWorkout } from "../lib/powerSplitStart";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";

const DAY_LABELS: Record<string, string> = { "1": "Day 1", "2": "Day 2", "3": "Day 3", "4": "Day 4" };
const DISPLAY_COLLAPSED_KEY = "gym-tracker-power-split-dayview-display-collapsed";
const REFERENCE_COLLAPSED_KEY = "gym-tracker-power-split-dayview-reference-collapsed";

export default function PowerSplitBlockPage() {
  const { id, weekNumber: weekNumberParam } = useParams<{ id: string; weekNumber: string }>();
  const navigate = useNavigate();
  const hasFloatingBar = useActiveWorkoutBar();
  const location = useLocation();
  // Arriving here from the Sheet view's switcher (or from the week-complete
  // celebration moving on to the next week) skips the page's own entrance
  // fade (it starts at opacity 0) — without this, every such hop replays a
  // ~0.4s fade-from-blank that reads as a flash, even though the page
  // itself loads instantly.
  const skipEntrance = !!(location.state as { fromSwitch?: boolean } | null)?.fromSwitch;
  const weekNumber = weekNumberParam ? Number(weekNumberParam) : null;
  const [block, setBlock] = useState<PsBlock | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dayId, setDayId] = useState<PsDayId>(1);
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState(false);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const { confirm, dialog } = useConfirm();

  // In-place day editor — a staged copy of this day's exercises, committed
  // only on Save (never one network call per keystroke). Called
  // unconditionally (React hook rules) even before `block` has loaded, with
  // zeroed-out maxes/plates that are never actually exercised until the
  // real block is in and the Edit button can be tapped.
  const editor = usePowerSplitDayEditor({
    blockId: id ?? "",
    weekNumber: weekNumber ?? 0,
    dayId,
    maxes: block?.maxes ?? { benchHalf: 0, squatHalf: 0, deadliftHalf: 0, ohpHalf: 0 },
    plates: block?.plates ?? { unit: "kg", barWeightHalf: 0, smallestPlateHalf: 0, dumbbellStepHalf: 0, cableStepHalf: 0 },
    onSaved: setBlock,
    confirm,
  });

  // Which exercise (by index into editor.draft) is being swapped for a
  // different one, via the same searchable library picker "+ Add exercise"
  // uses — null when nothing's being replaced. Restored across "View in
  // library" the same way the Sheet view's own replaceExIndex is, since
  // that's a real route change that unmounts this whole page.
  const replaceExIndexKey = `power-split-replace:${id ?? ""}:${weekNumber ?? 0}:${dayId}`;
  const [replaceExIndex, setReplaceExIndexState] = useState<number | null>(() => loadDraft<number>(replaceExIndexKey));
  function setReplaceExIndex(index: number | null) {
    setReplaceExIndexState(index);
    if (index == null) clearDraft(replaceExIndexKey);
    else saveDraft(replaceExIndexKey, index);
  }

  // Same storage keys as the Sheet view, so a filter set in either view
  // stays set in the other. Only whether the card itself is expanded is
  // page-local — it defaults collapsed here too, same reasoning as Sheet.
  const [displayCollapsed, setDisplayCollapsed] = usePersistedToggle(DISPLAY_COLLAPSED_KEY, true);
  const [referenceCollapsed, setReferenceCollapsed] = usePersistedToggle(REFERENCE_COLLAPSED_KEY, true);
  const [hideWarmups, setHideWarmups] = usePersistedToggle(DISPLAY_TOGGLE_KEYS.hideWarmups, false);
  const [hideAccessories, setHideAccessories] = usePersistedToggle(DISPLAY_TOGGLE_KEYS.hideAccessories, false);
  const [hideBodybuilding, setHideBodybuilding] = usePersistedToggle(DISPLAY_TOGGLE_KEYS.hideBodybuilding, false);
  const [hideTM, setHideTM] = usePersistedToggle(DISPLAY_TOGGLE_KEYS.hideTM, false);
  const [hideRPE, setHideRPE] = usePersistedToggle(DISPLAY_TOGGLE_KEYS.hideRPE, false);

  // Warm the Sheet view's lazy chunk as soon as Day view mounts, so tapping
  // "Sheet view" resolves instantly instead of showing Suspense's fallback
  // (a blank page-colored flash) while it downloads.
  useEffect(() => {
    import("./PowerSplitSheet");
  }, []);

  useEffect(() => {
    if (!id) return;
    getPowerSplitBlock(id)
      .then(setBlock)
      .catch((e) => setError((e as Error).message));
  }, [id]);

  // Lets the Hub's current-block card show "Week X, Day Y of 4" without
  // fetching anything itself.
  useEffect(() => {
    if (id && weekNumber != null) setPersistedWeek(id, weekNumber);
  }, [id, weekNumber]);
  useEffect(() => {
    if (id) setPersistedDay(id, dayId);
  }, [id, dayId]);

  // Needed up front for the picture icons on every exercise row/card, not
  // just lazily when starting a workout — same cached GET as every other
  // page that lists the library, so a repeat visit is instant.
  useEffect(() => {
    getExercises().then(setExercises).catch(() => {});
  }, []);

  // Which of this week's 4 days already have a completed workout logged —
  // sessions are matched by the exact name startPowerSplitDayWorkout gives
  // them ("Day X — Block N, Week W"), since that's the only link back to
  // a block/week/day a session carries. Used to mark a day done and skip
  // straight to the next undone one, instead of the lifter having to
  // remember and manually click past what they already finished.
  const [doneDays, setDoneDays] = useState<Set<PsDayId>>(new Set());
  // The lifter's actual current week/day — independent of whichever week
  // page they happen to be browsing right now. Without this, "Start
  // workout" started whatever week/day was on screen: tapping it while
  // just looking back at an already-finished week (e.g. week 1) re-started
  // THAT week's day instead of continuing the real current one (e.g. week
  // 4) — this scans every week of the block, in order, for the first one
  // that isn't fully logged yet, and the first undone day within it.
  const [realCurrent, setRealCurrent] = useState<{ weekNumber: number; dayId: PsDayId } | null>(null);
  // Kept around (not just the derived doneDays/realCurrent) so the editor
  // can look up last week's completed session for "what actually happened"
  // reference while editing — see PrevWeekReference.
  const [sessions, setSessions] = useState<SessionDto[]>([]);
  useEffect(() => {
    if (!block || weekNumber == null) return;
    const activeBlock = block;
    listSessions()
      .then((sessions) => {
        setSessions(sessions);
        function doneDaysForWeek(wNum: number): Set<PsDayId> {
          const done = new Set<PsDayId>();
          for (const d of [1, 2, 3, 4] as PsDayId[]) {
            const name = `Day ${d} — Block ${activeBlock.blockNumber}, Week ${wNum}`;
            if (sessions.some((s) => s.name === name && s.status === "completed")) done.add(d);
          }
          return done;
        }
        setDoneDays(doneDaysForWeek(weekNumber));

        let next: { weekNumber: number; dayId: PsDayId } | null = null;
        for (const w of activeBlock.weeks) {
          const wDone = doneDaysForWeek(w.weekNumber);
          if (wDone.size < 4) {
            next = { weekNumber: w.weekNumber, dayId: ([1, 2, 3, 4] as PsDayId[]).find((d) => !wDone.has(d))! };
            break;
          }
        }
        setRealCurrent(next);
      })
      .catch(() => {});
  }, [block?.blockNumber, weekNumber]);

  // Land on the first undone day for this week rather than always day 1 —
  // only on week/day-completion changes, not on every dayId click, so the
  // lifter can still freely look back at a day they already finished.
  useEffect(() => {
    if (doneDays.size === 0) return;
    if (doneDays.has(dayId) && doneDays.size < 4) {
      const nextUndone = ([1, 2, 3, 4] as PsDayId[]).find((d) => !doneDays.has(d));
      if (nextUndone) setDayId(nextUndone);
    }
  }, [doneDays]);

  // Fires once per block+week, the moment the 4th day gets logged.
  const [weekCelebration, setWeekCelebration] = useState<{ weekNumber: number; nextWeekNumber: number | null } | null>(null);
  useEffect(() => {
    if (!block || !id || weekNumber == null || doneDays.size !== 4) return;
    if (hasCelebratedWeek(id, weekNumber)) return;
    markWeekCelebrated(id, weekNumber);
    const idx = block.weeks.findIndex((w) => w.weekNumber === weekNumber);
    const next = idx >= 0 ? block.weeks[idx + 1] ?? null : null;
    setWeekCelebration({ weekNumber, nextWeekNumber: next?.weekNumber ?? null });
  }, [doneDays, block, id, weekNumber]);

  // Any of this page's bottom sheets being open shouldn't let the page
  // behind it keep scrolling on a touch drag — same idea as MuscleRecovery's
  // pinch-zoom lock, just gated on "is any sheet open" instead of "is zoomed".
  useEffect(() => {
    document.body.style.overflow = editor.addingExercise ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [editor.addingExercise]);

  const week = useMemo(() => block?.weeks.find((w) => w.weekNumber === weekNumber) ?? null, [block, weekNumber]);
  // Reference-only data for the editor's "what happened last week" line —
  // undefined (nothing shown) on week 1 or when last week's day wasn't
  // logged.
  const prevWeekExercises = useMemo(
    () => (block && weekNumber != null ? block.weeks.find((w) => w.weekNumber === weekNumber - 1)?.days[dayId] : undefined),
    [block, weekNumber, dayId]
  );
  const prevSession = useMemo(
    () => (block && weekNumber != null ? findCompletedSession(sessions, block.blockNumber, weekNumber - 1, dayId) : undefined),
    [block, weekNumber, dayId, sessions]
  );

  if (error) {
    return (
      <div className="min-h-screen px-4 pb-10 max-w-lg mx-auto flex flex-col gap-4" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
        <div className="flex items-center gap-3 pt-3">
          <BackButton variant="plain" to="/workout/power-split" />
        </div>
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      </div>
    );
  }
  if (!block || !id || weekNumber == null) return null;
  const blockId = id;
  const currentBlock = block;

  async function refresh(fn: () => Promise<PsBlock>) {
    setBusy(true);
    try {
      const updated = await fn();
      setBlock(updated);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleUndo() {
    await refresh(() => undoPowerSplit(blockId));
  }
  async function handleRedo() {
    await refresh(() => redoPowerSplit(blockId));
  }

  async function handleResetWeek() {
    if (!week) return;
    const ok = await confirm(`Reset Week ${week.weekNumber} to the generated numbers? This discards every hand edit on all 4 days.`);
    if (!ok) return;
    await refresh(() => resetPowerSplitWeekOverride(blockId, week.weekNumber));
  }

  async function handleStartWorkout() {
    // Always the real current week/day (see realCurrent above), never
    // whichever week/day the lifter happens to be viewing right now.
    const targetWeekNumber = realCurrent?.weekNumber ?? weekNumber;
    const targetDayId = realCurrent?.dayId ?? dayId;
    const targetWeek = currentBlock.weeks.find((w) => w.weekNumber === targetWeekNumber) ?? week;
    if (!targetWeek) return;
    setStarting(true);
    setError(null);
    try {
      const exerciseList = exercises.length > 0 ? exercises : await getExercises();
      if (exercises.length === 0) setExercises(exerciseList);
      const session = await startPowerSplitDayWorkout(currentBlock, targetWeek, targetDayId, exerciseList);
      navigate(`/session/${session.id}`);
    } catch (e) {
      setError((e as Error).message);
      setStarting(false);
    }
  }

  const deloadWeek = block.weeks[block.weeks.length - 1];
  const isClosed = !!block.closedAt;

  return (
    <div
      className={`min-h-screen px-4 ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto flex flex-col gap-4${skipEntrance ? "" : " animate-gt-page"}`}
      style={{ background: "var(--color-bg)", color: "var(--color-text)" }}
    >
      <Nav />
      <div className="flex items-center gap-2 pt-3">
        <BackButton variant="plain" to={`/workout/power-split/${blockId}`} />
        <div className="flex-1 flex items-center gap-1.5 text-xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          Block {block.blockNumber}
        </div>
        {!isClosed && !editor.editing && (
          <>
            <button onClick={handleUndo} disabled={busy} aria-label="Undo last change" className="h-8 px-2 rounded-full flex items-center gap-1 text-xs font-semibold disabled:opacity-30" style={{ color: "var(--color-neutral-400)" }}>
              <ArrowCounterClockwise size={15} />
              Undo
            </button>
            <button onClick={handleRedo} disabled={busy} aria-label="Redo last undone change" className="h-8 px-2 rounded-full flex items-center gap-1 text-xs font-semibold disabled:opacity-30" style={{ color: "var(--color-neutral-400)" }}>
              <ArrowClockwise size={15} />
              Redo
            </button>
          </>
        )}
        {!isClosed && week && !week.locked && (
          editor.editing ? (
            <>
              <button onClick={editor.undo} disabled={!editor.canUndo} aria-label="Undo last edit" className="w-8 h-8 rounded-full flex items-center justify-center disabled:opacity-25" style={{ color: "var(--color-neutral-400)" }}>
                <ArrowUUpLeft size={15} />
              </button>
              <button onClick={editor.redo} disabled={!editor.canRedo} aria-label="Redo edit" className="w-8 h-8 rounded-full flex items-center justify-center disabled:opacity-25" style={{ color: "var(--color-neutral-400)" }}>
                <ArrowUUpRight size={15} />
              </button>
              <button onClick={editor.cancel} disabled={editor.saving} className="h-8 px-2.5 rounded-full text-xs font-semibold disabled:opacity-30" style={{ color: "var(--color-neutral-400)" }}>
                Cancel
              </button>
              <button onClick={editor.save} disabled={editor.saving} className="h-8 px-3 rounded-full text-xs font-semibold disabled:opacity-40" style={{ background: "var(--neon)", color: "#0a0a0a" }}>
                {editor.saving ? "Saving..." : "Save"}
              </button>
            </>
          ) : (
            <button onClick={() => editor.enter(week.days[dayId])} aria-label="Edit this day's numbers" className="h-8 px-2.5 rounded-full flex items-center gap-1 text-xs font-semibold" style={{ color: "var(--color-accent)" }}>
              <PencilSimple size={14} weight="bold" />
              Edit
            </button>
          )
        )}
      </div>

      {!editor.editing && week && Object.keys(currentBlock.weekOverrides).some((k) => k.startsWith(`${week.weekNumber}-`)) && (
        <button
          onClick={handleResetWeek}
          disabled={busy}
          className="self-start text-xs font-semibold flex items-center gap-1 disabled:opacity-30"
          style={{ color: "var(--color-neutral-500)" }}
        >
          <ArrowCounterClockwise size={12} />
          Reset Week {week.weekNumber} to generated
        </button>
      )}

      {isClosed && (
        <div className="rounded-2xl px-3.5 py-2.5 text-xs font-semibold" style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-400)" }}>
          This block is closed. Read-only.
        </div>
      )}

      {/* ---- Daily view / Sheet view switcher ---- */}
      <div className="flex items-center gap-1 p-1 rounded-full" style={{ background: "var(--color-neutral-900)" }}>
        <button
          className="flex-1 h-8 rounded-full text-[13px] font-semibold flex items-center justify-center gap-1.5"
          style={{ background: "var(--neon)", color: "#0a0a0a" }}
        >
          <Barbell size={14} weight="bold" />
          Daily view
        </button>
        <button
          onClick={() => navigate(`/workout/power-split/${blockId}/week/${weekNumber}/sheet`, { state: { fromSwitch: true } })}
          className="flex-1 h-8 rounded-full text-[13px] font-semibold flex items-center justify-center gap-1.5"
          style={{ color: "var(--color-neutral-400)" }}
        >
          <FileText size={14} weight="bold" />
          Weekly sheet view
        </button>
      </div>

      {!isClosed && (
        <PowerSplitStatusCard
          weekNumber={weekNumber}
          totalWeeks={block.weeks.length}
          isDeload={weekNumber === deloadWeek.weekNumber}
          dayId={dayId}
          doneDays={doneDays}
        />
      )}

      {/* ---- Display options ---- */}
      <div className="rounded-2xl p-3.5 flex flex-col" style={{ background: "var(--color-neutral-900)", gap: displayCollapsed ? 0 : "0.5rem" }}>
        <button onClick={() => setDisplayCollapsed((c) => !c)} className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wide flex items-center gap-1.5" style={{ color: "var(--color-accent)" }}>
            <Sliders size={14} weight="bold" />
            Display options
          </span>
          <CaretDown
            size={14}
            weight="bold"
            color="var(--color-neutral-500)"
            style={{ transform: displayCollapsed ? "rotate(0deg)" : "rotate(180deg)", transition: "transform 0.25s ease" }}
          />
        </button>
        <div
          style={{
            display: "grid",
            gridTemplateRows: displayCollapsed ? "0fr" : "1fr",
            transition: "grid-template-rows 0.3s cubic-bezier(0.2, 0.8, 0.2, 1)",
            overflow: "hidden",
          }}
        >
          <div className="flex flex-col -mx-3.5" style={{ minHeight: 0 }}>
            <ToggleRow label="Hide warmup sets" on={hideWarmups} onClick={() => setHideWarmups((v) => !v)} />
            <ToggleRow label="Hide accessory exercises" on={hideAccessories} onClick={() => setHideAccessories((v) => !v)} />
            <ToggleRow label="Hide bodybuilding exercises" on={hideBodybuilding} onClick={() => setHideBodybuilding((v) => !v)} />
            <ToggleRow label="Hide %TM column" on={hideTM} onClick={() => setHideTM((v) => !v)} />
            <ToggleRow label="Hide RPE column" on={hideRPE} onClick={() => setHideRPE((v) => !v)} last />
          </div>
        </div>
      </div>

      {error && (
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      {week && (
        <PowerSplitReference
          maxes={block.maxes}
          weightUnit="kg"
          days={week.days}
          collapsed={referenceCollapsed}
          onToggleCollapsed={() => setReferenceCollapsed((c) => !c)}
        />
      )}

      <div className="flex justify-center gap-1.5">
        {([1, 2, 3, 4] as PsDayId[]).map((d) => {
          const on = d === dayId;
          const done = doneDays.has(d);
          return (
            <button
              key={d}
              onClick={() => !editor.editing && setDayId(d)}
              disabled={editor.editing && d !== dayId}
              className="shrink-0 h-8 px-3 rounded-full text-[13px] font-semibold flex items-center gap-1 whitespace-nowrap disabled:opacity-30"
              style={{
                border: `1px solid ${on ? "var(--neon)" : done ? "transparent" : "var(--color-neutral-700)"}`,
                background: on ? "var(--neon)" : done ? "var(--color-neutral-900)" : "transparent",
                color: on ? "#0a0a0a" : done ? "var(--color-neutral-600)" : "var(--color-text)",
              }}
            >
              {done ? <CheckCircle size={12} weight="fill" /> : <Barbell size={12} weight={on ? "bold" : "regular"} />}
              {DAY_LABELS[String(d)]}
            </button>
          );
        })}
      </div>

      {/* A week strictly ahead of the lifter's real current one is browsable
          (so they can preview upcoming numbers) but never actionable — this
          is what actually stops a BOK-style stray "Week 2 done, Week 1
          untouched" session: before this, tapping Start here still safely
          redirected to the real current day, but the editable exercise
          cards underneath it were live, so overrides made while just
          looking ahead could get logged as real progress on the wrong week. */}
      {week &&
        !editor.editing &&
        (() => {
          const isFutureWeek = !!realCurrent && weekNumber > realCurrent.weekNumber;
          if (isFutureWeek) {
            return (
              <div className="w-full h-11 rounded-full flex items-center justify-center gap-2 text-sm font-semibold" style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-500)" }}>
                <Lock size={15} weight="bold" />
                Locked — finish Week {realCurrent!.weekNumber} first
              </div>
            );
          }
          // realCurrent is, by construction, never a day that's already
          // done — so once it exists, it's always safe (and correct) to
          // start, regardless of whether the viewed day/week looks done.
          const targetDayId = realCurrent?.dayId ?? dayId;
          const targetWeekNumber = realCurrent?.weekNumber ?? weekNumber;
          const isTargetDone = !realCurrent && doneDays.has(dayId);
          const isViewingTarget = targetWeekNumber === weekNumber && targetDayId === dayId;
          return (
            <button
              onClick={() => handleStartWorkout()}
              disabled={starting || isTargetDone}
              className="btn-primary w-full h-11 text-sm flex items-center justify-center gap-2 disabled:opacity-40"
            >
              {isTargetDone ? (
                <>
                  <CheckCircle size={16} weight="bold" />
                  Day {dayId} done
                </>
              ) : (
                <>
                  <Barbell size={16} weight="bold" />
                  {starting
                    ? "Starting..."
                    : isViewingTarget
                      ? `Start Day ${targetDayId} workout`
                      : `Start Day ${targetDayId} workout (Week ${targetWeekNumber} — your current)`}
                </>
              )}
            </button>
          );
        })()}

      {week && !editor.editing && (
        <div className="flex flex-col gap-3">
          {week.days[dayId]
            .filter((ex) => !(hideAccessories && roleForExercise(ex) === "Accessory"))
            .filter((ex) => !(hideBodybuilding && roleForExercise(ex) === "Bodybuilding"))
            .map((ex, i) => (
            <ExerciseCard
              key={`${ex.exerciseName}-${ex.lineId}-${i}`}
              ex={ex}
              image={exercises.find((e) => e.name === ex.exerciseName)}
              hideWarmups={hideWarmups}
              hideTM={hideTM}
              hideRPE={hideRPE}
            />
          ))}
        </div>
      )}

      {editor.editing && editor.draft && (
        <div className="flex flex-col gap-3">
          {editor.draft.map((ex, exIndex, draft) => {
            const image = exercises.find((e) => e.name === ex.exerciseName);
            return (
              <EditableExerciseCard
                key={`${ex.exerciseName}-${ex.lineId}-${exIndex}`}
                ex={ex}
                image={image}
                onChangeWeightKg={(groupIndex, kg) => editor.setGroupWeightKg(exIndex, groupIndex, ex, kg)}
                onChangePercent={(groupIndex, pct) => editor.setGroupPercent(exIndex, groupIndex, ex, pct)}
                onChangeReps={(groupIndex, reps) => editor.updateGroup(exIndex, groupIndex, { reps })}
                onChangeSets={(groupIndex, sets) => editor.updateGroup(exIndex, groupIndex, { sets })}
                onChangeType={(groupIndex, type) =>
                  editor.updateGroup(exIndex, groupIndex, { isWarmup: type === "warmup", isDropset: type === "dropset", isAmrap: type === "amrap" })
                }
                onChangeNote={(note) => editor.updateExercise(exIndex, { note })}
                prevWeekExercises={prevWeekExercises}
                prevSession={prevSession}
                onAddGroup={() => editor.addGroup(exIndex)}
                onRemoveGroup={(groupIndex) => editor.removeGroup(exIndex, groupIndex)}
                onRemoveExercise={() => editor.removeExercise(exIndex)}
                onMoveUp={exIndex > 0 ? () => editor.moveExercise(exIndex, "up") : undefined}
                onMoveDown={exIndex < draft.length - 1 ? () => editor.moveExercise(exIndex, "down") : undefined}
                onViewInLibrary={
                  image
                    ? () => {
                        saveReturnScroll();
                        navigate(`/exercise/${image.id}`);
                      }
                    : undefined
                }
                onReplace={() => setReplaceExIndex(exIndex)}
              />
            );
          })}
          <button
            onClick={() => editor.setAddingExercise(true)}
            className="h-11 rounded-2xl flex items-center justify-center gap-2 text-sm font-semibold"
            style={{ border: "1.5px dashed var(--color-neutral-700)", color: "var(--color-neutral-400)" }}
          >
            <Plus size={16} weight="bold" />
            Add exercise
          </button>
          {editor.error && (
            <p className="text-sm" style={{ color: "var(--danger)" }}>
              {editor.error}
            </p>
          )}
        </div>
      )}

      <AddExercisePortal open={editor.addingExercise} onAdd={editor.handleAddExercise} onCancel={() => editor.setAddingExercise(false)} />
      <AddExercisePortal
        open={replaceExIndex != null}
        onAdd={(picked) => {
          const ex = picked[0];
          if (ex && replaceExIndex != null) editor.updateExercise(replaceExIndex, { exerciseName: ex.name });
          setReplaceExIndex(null);
        }}
        onCancel={() => setReplaceExIndex(null)}
      />

      {dialog}

      {weekCelebration && (
        <CelebrationOverlay
          icon={<Flag size={28} weight="fill" color="#0a0a0a" />}
          title={`Week ${weekCelebration.weekNumber} complete!`}
          subtitle={weekCelebration.nextWeekNumber != null ? `All 4 days logged. On to week ${weekCelebration.nextWeekNumber}.` : "All 4 days logged. Close the block when you're ready."}
          onDone={() => {
            const next = weekCelebration.nextWeekNumber;
            setWeekCelebration(null);
            if (next != null) navigate(`/workout/power-split/${blockId}/week/${next}`, { state: { fromSwitch: true } });
            else navigate(`/workout/power-split/${blockId}`);
          }}
        />
      )}
    </div>
  );
}

function ExerciseCard({
  ex,
  image,
  hideWarmups,
  hideTM,
  hideRPE,
}: {
  ex: PsExerciseBlock;
  image?: Exercise;
  hideWarmups: boolean;
  hideTM: boolean;
  hideRPE: boolean;
}) {
  const groups = hideWarmups ? ex.groups.filter((g) => !g.isWarmup) : ex.groups;
  if (groups.length === 0) return null;
  const roleStyle = SPLIT_ROLE_STYLE[roleForExercise(ex)];
  const cardBg = `color-mix(in oklab, ${roleStyle.background} 10%, var(--color-neutral-900))`;
  return (
    <div
      className="rounded-2xl p-3.5 flex flex-col gap-2"
      style={{ background: cardBg, borderLeft: `3px solid ${roleStyle.background}` }}
    >
      <div className="flex items-center gap-2.5">
        <span className="w-9 h-9 shrink-0 rounded-full overflow-hidden">
          <EntityImage name={ex.exerciseName} imageUrl={image?.imageUrl} thumbPath={image?.thumbPath} demoImageUrl={image?.demoImageUrl} />
        </span>
        <div className="text-[14px] font-semibold">
          {ex.exerciseName}
          {ex.note && <span className="ml-1.5 text-xs font-normal" style={{ color: "var(--color-neutral-500)" }}>({ex.note})</span>}
        </div>
      </div>
      <div className="flex items-center gap-2 px-2.5 text-[10px] font-semibold" style={{ color: "var(--color-neutral-600)" }}>
        <span className="w-14 shrink-0">Reps</span>
        <span className="flex-1">Weight</span>
        {!hideTM && <span className="w-10 text-right">%TM</span>}
        {!hideRPE && <span className="w-14 text-right">RPE</span>}
      </div>
      <div className="flex flex-col gap-1.5">
        {groups.map((g, groupIndex) => {
          const status = g.estimatedRir != null ? rirStatus(g.estimatedRir) : null;
          const repsLabel = g.isWarmup
            ? `W × ${g.reps}${g.repRangeMax ? `-${g.repRangeMax}` : ""}`
            : `${g.sets}x${g.reps}${g.repRangeMax ? `-${g.repRangeMax}` : ""}${g.isAmrap ? "+" : ""}`;
          const rpePrescribed = g.prescribedRir != null ? round1(10 - g.prescribedRir) : null;
          const rpeEstimated = g.estimatedRir != null ? round1(10 - g.estimatedRir) : null;
          return (
            <div
              // Index, not just g.key — several fixed-weight warm-up/ramp
              // sets on the same exercise can legitimately share a key
              // (e.g. multiple "work"-keyed warm-ups), and duplicate React
              // keys within one list make reconciliation unreliable across
              // re-renders (e.g. swiping between days), which showed up as
              // rows piling up instead of being replaced.
              key={`${g.key}-${groupIndex}`}
              className="flex items-center gap-2 rounded-xl px-2.5 py-2"
              style={{ background: g.isWarmup ? "transparent" : "var(--color-surface)" }}
            >
              <span className="text-xs w-14 shrink-0 whitespace-nowrap" style={{ color: g.isWarmup ? "var(--color-accent)" : "var(--color-neutral-500)" }}>
                {repsLabel}
              </span>
              <span className="flex-1 text-sm font-semibold whitespace-nowrap flex items-center gap-1.5">
                {formatKg(g.weightHalf)} kg
              </span>
              {!hideTM && (
                <span className="text-xs w-10 text-right whitespace-nowrap" style={{ color: "var(--color-neutral-500)" }}>
                  {g.actualPercent != null ? `${g.actualPercent}%` : "—"}
                </span>
              )}
              {!hideRPE && (
                <span className="text-xs w-14 text-right font-semibold whitespace-nowrap" style={{ color: status ? RIR_COLOR[status] : "var(--color-neutral-500)" }}>
                  {rpePrescribed != null ? `${rpePrescribed}${rpeEstimated != null ? ` (${rpeEstimated})` : ""}` : "—"}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

