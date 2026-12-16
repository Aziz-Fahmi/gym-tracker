import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowsClockwise, CaretDown, CaretUp, Info, Minus, Plus, Trash } from "@phosphor-icons/react";
import type { Exercise } from "@gym-tracker/shared";
import { barbellIncrementHalf, halfToKg, kgToHalf } from "@gym-tracker/shared";
import { EntityImage } from "./EntityImage";
import { ExercisePicker } from "./ExercisePicker";
import { KgInput } from "./KgInput";
import { roleForExercise, SPLIT_ROLE_STYLE } from "../lib/powerSplitDisplay";
import { addPowerSplitExerciseAddition, addPowerSplitExerciseRemoval, PsDayId, PsExerciseBlock, PsMaxes, PsPlateSettings, PsSetGroup, SessionDto, SetLogDto, setPowerSplitWeekOverride } from "../api";
import { saveDraft, loadDraft, clearDraft } from "../lib/pageDraft";
import { SetTypeSheet, type SetType } from "./SetTypeSheet";

// Matches the same session-name convention PowerSplitBlock/PowerSplitSheet
// already use to find "was this day logged" (startPowerSplitDayWorkout is
// the only thing that sets this name) — reused here to find *last* week's
// completed session for the day being edited, so edits can be made with
// what actually happened last time in view.
export function findCompletedSession(sessions: SessionDto[], blockNumber: number, weekNumber: number, dayId: PsDayId): SessionDto | undefined {
  const name = `Day ${dayId} — Block ${blockNumber}, Week ${weekNumber}`;
  return sessions.find((s) => s.name === name && s.status === "completed");
}

function summarizePlannedGroups(groups: PsSetGroup[]): string {
  const working = groups.filter((g) => !g.isWarmup);
  if (working.length === 0) return "—";
  return working.map((g) => `${g.sets}×${g.reps}@${halfToKg(g.weightHalf)}kg`).join(", ");
}

function summarizeLoggedSets(sets: SetLogDto[]): string {
  const working = sets.filter((s) => !s.isWarmup && s.isDone).sort((a, b) => a.setNumber - b.setNumber);
  if (working.length === 0) return "—";
  return working.map((s) => `${s.reps}@${s.weight}kg`).join(", ");
}

// Read-only "what happened last week" line shown while editing an exercise
// — planned numbers come straight off last week's materialized block (no
// extra fetch), logged numbers come off the matching completed session, if
// one exists. Renders nothing for week 1 or an exercise that didn't exist
// last week.
export function PrevWeekReference({
  exerciseName,
  exerciseId,
  prevWeekExercises,
  prevSession,
}: {
  exerciseName: string;
  exerciseId?: string;
  prevWeekExercises?: PsExerciseBlock[];
  prevSession?: SessionDto;
}) {
  const planned = prevWeekExercises?.find((e) => e.exerciseName === exerciseName);
  const entry = exerciseId ? prevSession?.entries.find((e) => e.exerciseId === exerciseId) : undefined;
  if (!planned && !entry) return null;
  return (
    <div className="flex flex-col text-[10px] leading-snug" style={{ color: "var(--color-neutral-500)" }}>
      <div>
        <span className="font-semibold">Last week: </span>
        {planned ? summarizePlannedGroups(planned.groups) : "—"}
      </div>
      {entry && (
        <div>
          <span className="font-semibold">Logged: </span>
          {summarizeLoggedSets(entry.sets)}
        </div>
      )}
    </div>
  );
}

export function blankSetGroup(): PsSetGroup {
  return {
    key: "single",
    sets: 3,
    reps: 8,
    weightHalf: 0,
    targetPercent: null,
    actualPercent: null,
    prescribedRir: null,
    estimatedRir: null,
    calcChain: "hand-added",
  };
}

// Shared in-place editing state/logic for one (week, day) of a Power Split
// block — used by both the Day view (PowerSplitBlock.tsx, one day at a
// time) and the Weekly sheet view (PowerSplitSheet.tsx, one instance per
// day table), so a save from either place goes through the exact same
// %TM<->weight math and the exact same endpoint, and both views pick up the
// result the next time they read the block from the server.
export function usePowerSplitDayEditor(opts: {
  blockId: string;
  weekNumber: number;
  dayId: PsDayId;
  maxes: PsMaxes;
  plates: PsPlateSettings;
  onSaved: (updated: import("../api").PsBlock) => void;
  confirm: (message: string) => Promise<boolean>;
  // Exercise names that may be saved — a hand-typed row that doesn't match
  // one exactly is rejected at save time, since starting a workout later
  // needs an exact library match (see lib/powerSplitStart.ts). Omit to skip
  // the check (Day view's picker-based add flow can never produce a miss).
  validNames?: Set<string>;
}) {
  const { blockId, weekNumber, dayId, maxes, plates, onSaved, confirm, validNames } = opts;
  // Tapping "View in library" on an added/swapped exercise is a real route
  // change — the whole Day/Sheet page this editor lives in unmounts — so
  // plain useState would silently drop every in-progress edit. Persisted the
  // same way ExercisePicker's own batch-mode draft survives that same
  // round-trip (see lib/pageDraft.ts's comment).
  const draftStorageKey = `power-split-edit:${blockId}:${weekNumber}:${dayId}`;
  type StoredEditState = {
    editing: boolean;
    draft: PsExerciseBlock[] | null;
    original: PsExerciseBlock[] | null;
    past: PsExerciseBlock[][];
    future: PsExerciseBlock[][];
    addingExercise: boolean;
  };
  const restored = loadDraft<StoredEditState>(draftStorageKey);
  const [editing, setEditing] = useState(restored?.editing ?? false);
  const [draft, setDraft] = useState<PsExerciseBlock[] | null>(restored?.draft ?? null);
  const [saving, setSaving] = useState(false);
  // Restored too — so tapping "View in library" from inside the add-exercise
  // sheet, then coming back, reopens that same sheet instead of just
  // silently landing back on the day with it closed.
  const [addingExercise, setAddingExercise] = useState(restored?.addingExercise ?? false);
  const [error, setError] = useState<string | null>(null);
  // Undo/redo over the in-progress draft only — a safety net for mistakes
  // made mid-edit, separate from the block-level Undo/Redo button (which
  // undoes committed actions like addWeek/plateChange via PowerSplitAudit).
  // Capped so a long editing session can't grow this unbounded.
  const [past, setPast] = useState<PsExerciseBlock[][]>(restored?.past ?? []);
  const [future, setFuture] = useState<PsExerciseBlock[][]>(restored?.future ?? []);
  const HISTORY_LIMIT = 50;

  function commit(next: PsExerciseBlock[]) {
    if (draft) setPast((p) => [...p, draft].slice(-HISTORY_LIMIT));
    setFuture([]);
    setDraft(next);
  }
  function undo() {
    if (past.length === 0) return;
    const prev = past[past.length - 1];
    setPast((p) => p.slice(0, -1));
    if (draft) setFuture((f) => [draft, ...f].slice(0, HISTORY_LIMIT));
    setDraft(prev);
  }
  function redo() {
    if (future.length === 0) return;
    const next = future[0];
    setFuture((f) => f.slice(1));
    if (draft) setPast((p) => [...p, draft].slice(-HISTORY_LIMIT));
    setDraft(next);
  }
  const canUndo = past.length > 0;
  const canRedo = future.length > 0;

  function maxHalfForLiftId(liftId: PsExerciseBlock["liftId"]): number | null {
    if (liftId === "squat") return maxes.squatHalf;
    if (liftId === "bench") return maxes.benchHalf;
    if (liftId === "deadlift") return maxes.deadliftHalf;
    if (liftId === "ohp") return maxes.ohpHalf;
    return null;
  }

  // Kept untouched alongside the draft so save() can diff "what exercises
  // changed" against it — which exercises were added/removed carries
  // forward to later weeks (see exercise-addition/removal below); the
  // numbers themselves still only ever apply to this one week.
  const [original, setOriginal] = useState<PsExerciseBlock[] | null>(restored?.original ?? null);

  // Continuous autosave while editing — survives both the "View in library"
  // route change and a plain refresh, same as ExercisePicker's own draft.
  useEffect(() => {
    if (editing) saveDraft(draftStorageKey, { editing, draft, original, past, future, addingExercise });
    else clearDraft(draftStorageKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, draft, original, past, future, addingExercise]);

  function enter(source: PsExerciseBlock[]) {
    setDraft(source.map((ex) => ({ ...ex, groups: ex.groups.map((g) => ({ ...g })) })));
    setOriginal(source);
    setPast([]);
    setFuture([]);
    setError(null);
    setEditing(true);
  }
  function cancel() {
    setEditing(false);
    setDraft(null);
    setOriginal(null);
    setPast([]);
    setFuture([]);
    setError(null);
    clearDraft(draftStorageKey);
  }

  function updateExercise(exIndex: number, patch: Partial<PsExerciseBlock>) {
    if (!draft) return;
    const next = [...draft];
    next[exIndex] = { ...next[exIndex], ...patch };
    commit(next);
  }
  // Reordering is display/session order only — no lineId or role is
  // touched, so a moved exercise keeps whatever %TM/role logic it already
  // had.
  function moveExercise(exIndex: number, direction: "up" | "down") {
    if (!draft) return;
    const targetIndex = direction === "up" ? exIndex - 1 : exIndex + 1;
    if (targetIndex < 0 || targetIndex >= draft.length) return;
    const next = [...draft];
    [next[exIndex], next[targetIndex]] = [next[targetIndex], next[exIndex]];
    commit(next);
  }
  // A blank row added directly in the Weekly sheet view's inline table — no
  // exercise picker sheet. The lifter types the exact library name
  // themselves and picks its display role; save() below rejects any name
  // that doesn't match the library exactly, since starting a workout later
  // needs that exact match (see lib/powerSplitStart.ts).
  function addBlankRow() {
    commit([
      ...(draft ?? []),
      { exerciseName: "", dayId, lineId: null, isMainLift: false, liftId: null, displayRole: "Bodybuilding" as const, groups: [blankSetGroup()] },
    ]);
  }

  function updateGroup(exIndex: number, groupIndex: number, patch: Partial<PsSetGroup>) {
    if (!draft) return;
    const next = [...draft];
    const ex = next[exIndex];
    const groups = [...ex.groups];
    groups[groupIndex] = { ...groups[groupIndex], ...patch };
    next[exIndex] = { ...ex, groups };
    commit(next);
  }
  function setGroupWeightKg(exIndex: number, groupIndex: number, ex: PsExerciseBlock, weightKg: number) {
    const weightHalf = kgToHalf(weightKg);
    const maxHalf = maxHalfForLiftId(ex.liftId);
    const targetPercent = maxHalf ? Math.round((weightHalf / maxHalf) * 100) : null;
    updateGroup(exIndex, groupIndex, { weightHalf, targetPercent, actualPercent: targetPercent });
  }
  function setGroupPercent(exIndex: number, groupIndex: number, ex: PsExerciseBlock, pct: number) {
    const maxHalf = maxHalfForLiftId(ex.liftId);
    if (!maxHalf) return;
    const incrementHalf = barbellIncrementHalf(plates);
    const weightHalf = Math.round((maxHalf * (pct / 100)) / incrementHalf) * incrementHalf;
    updateGroup(exIndex, groupIndex, { weightHalf, targetPercent: pct, actualPercent: pct });
  }
  function addGroup(exIndex: number) {
    if (!draft) return;
    const next = [...draft];
    const ex = next[exIndex];
    const last = ex.groups[ex.groups.length - 1];
    next[exIndex] = { ...ex, groups: [...ex.groups, last ? { ...last } : blankSetGroup()] };
    commit(next);
  }
  async function removeGroup(exIndex: number, groupIndex: number) {
    const ex = draft?.[exIndex];
    if (!ex || ex.groups.length <= 1) return;
    const ok = await confirm("Remove this set?");
    if (!ok || !draft) return;
    const next = [...draft];
    const target = next[exIndex];
    next[exIndex] = { ...target, groups: target.groups.filter((_, i) => i !== groupIndex) };
    commit(next);
  }
  async function removeExercise(exIndex: number) {
    const ok = await confirm(`Remove ${draft?.[exIndex]?.exerciseName}?`);
    if (!ok || !draft) return;
    commit(draft.filter((_, i) => i !== exIndex));
  }
  function handleAddExercise(picked: Exercise[]) {
    setAddingExercise(false);
    const ex = picked[0];
    if (!ex) return;
    commit([...(draft ?? []), { exerciseName: ex.name, dayId, lineId: null, isMainLift: false, liftId: null, groups: [blankSetGroup()] }]);
  }
  async function save() {
    if (!draft) return;
    setError(null);
    if (validNames) {
      const empty = draft.find((ex) => !ex.exerciseName.trim());
      if (empty) return setError("Every row needs an exercise name.");
      const unmatched = draft.find((ex) => !validNames.has(ex.exerciseName));
      if (unmatched) return setError(`"${unmatched.exerciseName}" isn't in your exercise library — pick an exact match.`);
    }
    setSaving(true);
    try {
      // Which exercises were added/removed (by name) carries forward to
      // every later week — recorded separately from the week-override
      // snapshot below, which stays single-week-only for the numbers.
      const addedExercises = original ? draft.filter((ex) => !original.some((o) => o.exerciseName === ex.exerciseName)) : [];
      const removedNames = original ? original.filter((o) => !draft.some((ex) => ex.exerciseName === o.exerciseName)).map((o) => o.exerciseName) : [];

      let updated = await setPowerSplitWeekOverride(blockId, { weekNumber, dayId, exercises: draft });
      for (const ex of addedExercises) {
        const exIndex = draft.findIndex((d) => d.exerciseName === ex.exerciseName);
        const insertAfter = exIndex > 0 ? draft[exIndex - 1].exerciseName : null;
        updated = await addPowerSplitExerciseAddition(blockId, { dayId, fromWeek: weekNumber, exercise: ex, insertAfter });
      }
      for (const exerciseName of removedNames) {
        updated = await addPowerSplitExerciseRemoval(blockId, { dayId, fromWeek: weekNumber, exerciseName });
      }

      onSaved(updated);
      setEditing(false);
      setDraft(null);
      setOriginal(null);
      setPast([]);
      setFuture([]);
      clearDraft(draftStorageKey);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return {
    editing,
    draft,
    saving,
    addingExercise,
    error,
    canUndo,
    canRedo,
    undo,
    redo,
    enter,
    cancel,
    save,
    setAddingExercise,
    updateExercise,
    moveExercise,
    addBlankRow,
    updateGroup,
    setGroupWeightKg,
    setGroupPercent,
    addGroup,
    removeGroup,
    removeExercise,
    handleAddExercise,
  };
}

// The in-place day editor's per-exercise card — every row directly
// editable (reps/sets/weight, and %TM for a main lift, each keeping the
// other two in sync), plus add/remove a set and remove the whole exercise.
export function EditableExerciseCard({
  ex,
  image,
  onChangeWeightKg,
  onChangePercent,
  onChangeReps,
  onChangeSets,
  onChangeType,
  onChangeNote,
  onAddGroup,
  onRemoveGroup,
  onRemoveExercise,
  onMoveUp,
  onMoveDown,
  onViewInLibrary,
  onReplace,
  prevWeekExercises,
  prevSession,
}: {
  ex: PsExerciseBlock;
  image?: Exercise;
  onChangeWeightKg: (groupIndex: number, kg: number) => void;
  onChangePercent: (groupIndex: number, pct: number) => void;
  onChangeReps: (groupIndex: number, reps: number) => void;
  onChangeSets: (groupIndex: number, sets: number) => void;
  onChangeType: (groupIndex: number, type: SetType) => void;
  onChangeNote: (note: string) => void;
  onAddGroup: () => void;
  onRemoveGroup: (groupIndex: number) => void;
  onRemoveExercise: () => void;
  // Omitted (not just disabled) at the top/bottom of the list — same
  // convention as SetTypeSheet's onMoveUp/onMoveDown.
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  // Omitted (not shown) if this exercise's name doesn't match a library
  // entry — can't open a detail page for an exercise the library doesn't
  // know about.
  onViewInLibrary?: () => void;
  onReplace?: () => void;
  // Last week's planned numbers for this exercise + the matching completed
  // session, if any — both optional since there's nothing to show on week 1
  // or for an exercise that was just added.
  prevWeekExercises?: PsExerciseBlock[];
  prevSession?: SessionDto;
}) {
  const roleStyle = SPLIT_ROLE_STYLE[roleForExercise(ex)];
  const cardBg = `color-mix(in oklab, ${roleStyle.background} 10%, var(--color-neutral-900))`;
  const [typeSheetGroup, setTypeSheetGroup] = useState<number | null>(null);
  return (
    <div className="rounded-2xl p-3.5 flex flex-col gap-2.5" style={{ background: cardBg, borderLeft: `3px solid ${roleStyle.background}` }}>
      <div className="flex items-center gap-2.5">
        <span className="w-9 h-9 shrink-0 rounded-full overflow-hidden">
          <EntityImage name={ex.exerciseName} imageUrl={image?.imageUrl} thumbPath={image?.thumbPath} demoImageUrl={image?.demoImageUrl} />
        </span>
        <div className="flex-1 text-[14px] font-semibold truncate">{ex.exerciseName}</div>
        {onViewInLibrary && (
          <button onClick={onViewInLibrary} aria-label="View in library" title="View in library" className="w-7 h-7 rounded-full flex items-center justify-center shrink-0" style={{ color: "var(--color-neutral-500)" }}>
            <Info size={14} />
          </button>
        )}
        {onReplace && (
          <button onClick={onReplace} aria-label="Replace exercise" title="Replace exercise" className="w-7 h-7 rounded-full flex items-center justify-center shrink-0" style={{ color: "var(--color-neutral-500)" }}>
            <ArrowsClockwise size={14} />
          </button>
        )}
        {onMoveUp && (
          <button onClick={onMoveUp} aria-label="Move exercise up" className="w-7 h-7 rounded-full flex items-center justify-center shrink-0" style={{ color: "var(--color-neutral-500)" }}>
            <CaretUp size={14} weight="bold" />
          </button>
        )}
        {onMoveDown && (
          <button onClick={onMoveDown} aria-label="Move exercise down" className="w-7 h-7 rounded-full flex items-center justify-center shrink-0" style={{ color: "var(--color-neutral-500)" }}>
            <CaretDown size={14} weight="bold" />
          </button>
        )}
        <button onClick={onRemoveExercise} aria-label="Remove exercise" className="w-7 h-7 rounded-full flex items-center justify-center shrink-0" style={{ color: "var(--color-neutral-500)" }}>
          <Trash size={14} />
        </button>
      </div>

      <PrevWeekReference exerciseName={ex.exerciseName} exerciseId={image?.id} prevWeekExercises={prevWeekExercises} prevSession={prevSession} />

      <input
        value={ex.note ?? ""}
        onChange={(e) => onChangeNote(e.target.value)}
        placeholder="Note for this exercise this week (optional)"
        className="h-8 px-2.5 rounded-lg text-xs outline-none"
        style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-surface)", color: "var(--color-text)" }}
      />

      <div className="flex flex-col gap-2">
        {ex.groups.map((g, groupIndex) => (
          <div key={groupIndex} className="rounded-xl p-2.5 flex flex-col gap-2" style={{ background: "var(--color-surface)" }}>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setTypeSheetGroup(groupIndex)}
                aria-label="Choose set type"
                className="w-8 h-8 rounded-lg flex flex-col items-center justify-center shrink-0"
                style={{ background: "var(--color-neutral-800)" }}
              >
                <span
                  className="text-[13px] font-bold leading-none"
                  style={{ color: g.isWarmup ? "var(--color-accent)" : g.isDropset ? "var(--danger)" : g.isAmrap ? "var(--color-accent)" : "var(--color-neutral-400)" }}
                >
                  {g.isWarmup ? "W" : g.isDropset ? "D" : g.isAmrap ? "A" : "•"}
                </span>
              </button>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => onChangeSets(groupIndex, Math.max(1, g.sets - 1))}
                  aria-label="Fewer sets"
                  className="w-6 h-6 rounded-full flex items-center justify-center shrink-0"
                  style={{ background: "var(--color-neutral-800)" }}
                >
                  <Minus size={11} />
                </button>
                <span className="w-5 text-center text-xs font-semibold">{g.sets}</span>
                <button
                  onClick={() => onChangeSets(groupIndex, g.sets + 1)}
                  aria-label="More sets"
                  className="w-6 h-6 rounded-full flex items-center justify-center shrink-0"
                  style={{ background: "var(--color-neutral-800)" }}
                >
                  <Plus size={11} />
                </button>
              </div>
              <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                ×
              </span>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => onChangeReps(groupIndex, Math.max(1, g.reps - 1))}
                  aria-label="Fewer reps"
                  className="w-6 h-6 rounded-full flex items-center justify-center shrink-0"
                  style={{ background: "var(--color-neutral-800)" }}
                >
                  <Minus size={11} />
                </button>
                <span className="w-6 text-center text-sm font-semibold">{g.reps}</span>
                <button
                  onClick={() => onChangeReps(groupIndex, g.reps + 1)}
                  aria-label="More reps"
                  className="w-6 h-6 rounded-full flex items-center justify-center shrink-0"
                  style={{ background: "var(--color-neutral-800)" }}
                >
                  <Plus size={11} />
                </button>
              </div>
              <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                reps
              </span>
              <div className="flex-1" />
              {ex.groups.length > 1 && (
                <button onClick={() => onRemoveGroup(groupIndex)} aria-label="Remove set" className="w-7 h-7 rounded-full flex items-center justify-center" style={{ color: "var(--color-neutral-500)" }}>
                  <Trash size={12} />
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => onChangeWeightKg(groupIndex, Math.max(0, halfToKg(g.weightHalf) - 1.25))}
                aria-label="Decrease weight by 1.25kg"
                className="w-7 h-7 rounded-full flex items-center justify-center shrink-0"
                style={{ background: "var(--color-neutral-800)" }}
              >
                <Minus size={12} />
              </button>
              <KgInput
                step={0.5}
                max={500}
                value={halfToKg(g.weightHalf)}
                onChange={(kg) => onChangeWeightKg(groupIndex, kg)}
                className="w-20 h-9 px-2.5 rounded-lg text-sm outline-none text-center"
                style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-bg)", color: "var(--color-text)" }}
              />
              <button
                onClick={() => onChangeWeightKg(groupIndex, halfToKg(g.weightHalf) + 1.25)}
                aria-label="Increase weight by 1.25kg"
                className="w-7 h-7 rounded-full flex items-center justify-center shrink-0"
                style={{ background: "var(--color-neutral-800)" }}
              >
                <Plus size={12} />
              </button>
              <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                kg
              </span>
              {ex.liftId != null && (
                <>
                  <input
                    type="number"
                    inputMode="numeric"
                    value={g.targetPercent ?? ""}
                    onChange={(e) => {
                      const pct = Number(e.target.value);
                      if (Number.isFinite(pct)) onChangePercent(groupIndex, pct);
                    }}
                    className="w-14 h-9 px-2 rounded-lg text-sm text-center outline-none"
                    style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-bg)", color: "var(--color-text)" }}
                  />
                  <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                    %TM
                  </span>
                </>
              )}
            </div>
          </div>
        ))}
      </div>

      <button onClick={onAddGroup} className="h-9 rounded-xl flex items-center justify-center gap-1.5 text-xs font-semibold" style={{ background: "var(--color-neutral-800)", color: "var(--color-neutral-300)" }}>
        <Plus size={13} weight="bold" />
        Add set
      </button>
      {typeSheetGroup != null && (
        <SetTypeSheet
          onClose={() => setTypeSheetGroup(null)}
          onSelect={(type) => {
            onChangeType(typeSheetGroup, type);
            setTypeSheetGroup(null);
          }}
          onRemove={() => {
            onRemoveGroup(typeSheetGroup);
            setTypeSheetGroup(null);
          }}
        />
      )}
    </div>
  );
}

// Bottom-sheet exercise picker for "Add exercise" — portaled, same shell
// every other bottom sheet in the app uses.
export function AddExercisePortal({ open, onAdd, onCancel }: { open: boolean; onAdd: (exercises: Exercise[]) => void; onCancel: () => void }) {
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end animate-gt-fade" style={{ background: "rgba(0,0,0,.6)" }} onClick={onCancel}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg mx-auto flex flex-col gap-3 p-4 pb-5 animate-gt-sheet"
        style={{ background: "var(--color-surface)", borderRadius: "24px 24px 0 0", maxHeight: "85vh" }}
      >
        <div className="w-9 h-1 rounded-full mx-auto mb-1" style={{ background: "var(--color-neutral-700)" }} />
        <ExercisePicker single onAdd={onAdd} onCancel={onCancel} />
      </div>
    </div>,
    document.body
  );
}
