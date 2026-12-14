import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Minus, Plus, ArrowsClockwise, CalendarBlank, MagnifyingGlass, Trash, DotsSixVertical, CaretDown, Info, X } from "@phosphor-icons/react";
import type { Exercise } from "@gym-tracker/shared";
import {
  ActivityDto,
  createCustomProgram,
  getActivities,
  getAdminUserExerciseRestDefaults,
  getAdminUserPrograms,
  getAdminUserRepMaxes,
  getAdminUserSessions,
  getExerciseRestDefaults,
  getProgram,
  getPrograms,
  ProgramDetail,
  setAdminUserExerciseRestDefault,
  setExerciseRestDefault,
  setUserBodybuildingProgram,
  updateCustomProgram,
} from "../api";
import { BbLastWeekSummary, getLastWeekNote, getLastWeekSet, summarizeLastClosedBbWeek } from "../lib/bodybuildingWeeks";
import { BackButton } from "../components/BackButton";
import { useConfirm } from "../components/ConfirmDialog";
import { ExercisePicker } from "../components/ExercisePicker";
import { EntityImage } from "../components/EntityImage";
import { DropdownMenu } from "../components/DropdownMenu";
import { SwipeToDelete } from "../components/SwipeToDelete";
import { SetType, SetTypeSheet } from "../components/SetTypeSheet";
import { getActivityIcon } from "../lib/activityIcons";
import { saveReturnScroll, consumeReturnScroll } from "../lib/returnScroll";
import { saveDraft, loadDraft, clearDraft } from "../lib/pageDraft";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";
import { ClearButton } from "../components/ClearButton";
import { toDisplayWeight, toStoredWeight, useUserUnits, WeightUnit } from "../lib/units";
import { estimateRPE, formatSeconds, sortWarmupFirst } from "../lib/sets";
import { NumberWheelPicker } from "../components/NumberWheelPicker";
import { RestDurationPicker } from "../components/RestDurationPicker";
import { isAtCharLimit, NAME_MAX_LENGTH, NOTES_MAX_LENGTH, useCharLimitWarning } from "../lib/inputLimits";
import { InlineFieldWarning } from "../components/Toast";

interface DraftSet {
  targetReps: number;
  // Canonical kg, stored as a string the same way the rest of the app's
  // draft-form fields do — converted to/from the display unit only at input boundaries.
  fixedWeight: string;
  isWarmup: boolean;
  isDropset: boolean;
  isAmrap: boolean;
}

interface DraftExercise {
  exercise: Exercise;
  sets: DraftSet[];
  notes: string;
}

// Notes fields auto-grow to fit their content instead of offering a manual
// resize handle — call on mount (as a ref callback) and on every keystroke
// (onInput) so the height always matches what's actually typed.
function resizeTextarea(el: HTMLTextAreaElement | null) {
  if (!el) return;
  el.style.height = "auto";
  el.style.height = `${el.scrollHeight}px`;
}

// `targetReps` doubles as a seconds count for a timed exercise (Plank, etc.)
// — see lib/sets.ts's formatSeconds — so a fresh set's default needs to be a
// sane hold time, not a sane rep count.
function blankDraftSet(isTimed?: boolean): DraftSet {
  return { targetReps: isTimed ? 30 : 8, fixedWeight: "", isWarmup: false, isDropset: false, isAmrap: false };
}

// 1 warmup + 3 working sets — a newly-added exercise used to start at 3 plain
// sets with nothing marked as warmup, which read as "forgot to warm up" on
// every single exercise added. This is also the shape a coach wants when
// leaving a split for a client: something sane to start from rather than
// three blank sets they have to configure from zero.
function defaultDraftSets(isTimed?: boolean): DraftSet[] {
  return [{ ...blankDraftSet(isTimed), isWarmup: true }, blankDraftSet(isTimed), blankDraftSet(isTimed), blankDraftSet(isTimed)];
}

// A planned cardio/activity slot for the day (e.g. "Cycling, 20 min") — tracked
// by time rather than sets/reps, so it lives alongside `exercises` but never
// mixes into the set-based structure above.
interface DraftActivity {
  activity: ActivityDto;
  targetDurationSec?: number | null;
}

interface DraftDay {
  label: string;
  exercises: DraftExercise[];
  activities: DraftActivity[];
}

// Shared by the edit-loading effect and the "import a split" pickers (both
// coach flows and the regular edit flow need the exact same server-shape ->
// draft-shape conversion).
function programToDraft(program: ProgramDetail): { name: string; description: string; days: DraftDay[]; blockWeeks: number | null } {
  const week = program.weeks[0];
  const days: DraftDay[] = (week?.days ?? []).map((d) => ({
    label: d.label ?? "Day",
    exercises: (d.exerciseSlots ?? [])
      .filter((slot) => slot.exercise)
      .map((slot) => ({
        exercise: slot.exercise as Exercise,
        notes: slot.notes ?? "",
        sets:
          slot.sets.length > 0
            ? sortWarmupFirst(
                [...slot.sets]
                  .sort((a, b) => a.setNumber - b.setNumber)
                  .map((s) => ({
                    targetReps: s.targetReps ?? 8,
                    fixedWeight: s.fixedWeight != null ? String(s.fixedWeight) : "",
                    isWarmup: s.isWarmup,
                    isDropset: s.isDropset,
                    isAmrap: s.isAmrap,
                  }))
              )
            : defaultDraftSets(slot.exercise?.isTimed),
      })),
    activities: (d.activities ?? []).map((a) => ({ activity: a.activity, targetDurationSec: a.targetDurationSec ?? null })),
  }));
  return { name: program.name, description: program.description ?? "", days, blockWeeks: program.blockWeeks ?? null };
}

// Minimal picker for adding one activity (with an optional target time) to a
// routine day — deliberately simpler than ExercisePicker's multi-select
// library browser since a routine only ever needs a handful of cardio slots,
// each with its own target time entered right where it's picked.
function ActivityPickerForDay({ onAdd, onCancel }: { onAdd: (activity: ActivityDto, targetDurationSec: number | null) => void; onCancel: () => void }) {
  const [activities, setActivities] = useState<ActivityDto[]>([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<ActivityDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Optional goal time for this activity — minutes in the UI, converted to
  // seconds (ProgramDayActivity.targetDurationSec) on add. 0 = no target.
  const [targetMinutes, setTargetMinutes] = useState(0);

  useEffect(() => {
    getActivities(query || undefined)
      .then(setActivities)
      .catch((e) => setError(e.message));
  }, [query]);

  return (
    <div className="rounded-[18px] p-3.5 flex flex-col gap-2.5" style={{ background: "var(--color-surface)" }}>
      {error && (
        <p className="text-xs" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}
      <div className="relative">
        <input
          autoFocus
          placeholder="Search activities…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full h-10 pl-3 pr-8 rounded-xl text-sm outline-none"
          style={{ background: "var(--color-neutral-900)", color: "var(--color-text)" }}
        />
        {query && <ClearButton onClear={() => setQuery("")} style={{ right: 10 }} />}
      </div>
      <div className="flex flex-col gap-1 max-h-44 overflow-y-auto">
        {activities.map((a) => {
          const Icon = getActivityIcon(a);
          return (
            <button
              key={a.id}
              onClick={() => setSelected(a)}
              className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-sm text-left"
              style={{ background: selected?.id === a.id ? "var(--color-accent-900)" : "transparent", color: selected?.id === a.id ? "var(--color-accent-200)" : "var(--color-text)" }}
            >
              <Icon size={16} color="var(--color-accent)" />
              {a.name}
            </button>
          );
        })}
        {activities.length === 0 && (
          <p className="text-sm px-2.5 py-2" style={{ color: "var(--color-neutral-500)" }}>
            No activities found.
          </p>
        )}
      </div>
      {selected && (
        <div className="flex items-center justify-between px-1">
          <span className="text-sm" style={{ color: "var(--color-neutral-400)" }}>
            Target time (optional)
          </span>
          <div className="flex items-center h-9 rounded-xl" style={{ background: "var(--color-neutral-900)" }}>
            <button onClick={() => setTargetMinutes((m) => Math.max(0, m - 5))} aria-label="Less time" className="w-8 h-full flex items-center justify-center" style={{ color: "var(--color-neutral-400)" }}>
              <Minus size={13} />
            </button>
            <span className="w-14 text-center text-sm font-semibold">{targetMinutes > 0 ? `${targetMinutes} min` : "—"}</span>
            <button onClick={() => setTargetMinutes((m) => m + 5)} aria-label="More time" className="w-8 h-full flex items-center justify-center" style={{ color: "var(--color-neutral-400)" }}>
              <Plus size={13} />
            </button>
          </div>
        </div>
      )}
      <div className="flex gap-2">
        <button onClick={onCancel} className="flex-1 h-10 rounded-full text-sm" style={{ border: "1px solid var(--color-divider)" }}>
          Cancel
        </button>
        <button
          onClick={() => selected && onAdd(selected, targetMinutes > 0 ? targetMinutes * 60 : null)}
          disabled={!selected}
          className="btn-primary flex-1 h-10 text-sm"
        >
          Add activity
        </button>
      </div>
    </div>
  );
}

// Mirrors the live-workout SetRow's stepper layout (components/SetRow.tsx)
// — numbered slot, weight/reps steppers in neutral-900 pills — instead of
// plain number inputs, so planning a routine feels like the screen it's
// planning for. The index slot opens the same SetTypeSheet picker the live
// SetRow uses (Normal / Warmup / Dropset / AMRAP / Remove Set), instead of
// blind-cycling through types on repeated taps.
function RoutineSetRow({
  displayNumber,
  set,
  weightUnit,
  equipment,
  onChange,
  onDelete,
  deletable,
  onDragPointerDown,
  rpe,
  isTimed,
  highlight,
}: {
  // Position among this exercise's non-warmup sets (1-based) — warmups
  // never occupy "set 1"; the first real working set is always "1"
  // regardless of how many warmups precede it.
  displayNumber: number;
  set: DraftSet;
  weightUnit: WeightUnit;
  equipment?: string | null;
  onChange: (patch: Partial<DraftSet>) => void;
  onDelete: () => void;
  deletable: boolean;
  onDragPointerDown: (e: React.PointerEvent) => void;
  // Estimated RPE this prescribed weight/reps would land at for the
  // client, from their own e1RM for this exercise — null when there's no
  // target user, no logged history for it yet, or no weight entered.
  rpe: number | null;
  // Hold-for-time move (Plank, etc.) — `targetReps` holds SECONDS instead of
  // a rep count, see lib/sets.ts's formatSeconds.
  isTimed?: boolean;
  // Coaching flow only — how this exact set went the last closed week:
  // "met" (green tint), "missed" (red tint), or undefined (no data, no tint).
  highlight?: "met" | "missed";
}) {
  const repsStep = isTimed ? 5 : 1;
  const isDumbbell = equipment?.toLowerCase() === "dumbbell";
  const weightStep = weightUnit === "kg" ? (isDumbbell ? 1 : 1.25) : 5;
  // Same reasoning as SetRow.tsx's repsMax — resistance-loaded equipment
  // tops out well under 50 reps a set, bodyweight/band/other can run higher.
  const LOW_MAX_REPS_EQUIPMENT = new Set(["dumbbell", "barbell", "machine", "cable", "kettlebell"]);
  const repsMax = isTimed ? 600 : LOW_MAX_REPS_EQUIPMENT.has(equipment?.toLowerCase() ?? "") ? 30 : 100;
  const displayWeight = set.fixedWeight ? toDisplayWeight(Number(set.fixedWeight), weightUnit) : null;
  const [wheelField, setWheelField] = useState<"weight" | "reps" | null>(null);
  const [typeSheetOpen, setTypeSheetOpen] = useState(false);

  function setWeight(value: number | null) {
    onChange({ fixedWeight: value != null && !Number.isNaN(value) ? String(toStoredWeight(Math.max(0, value), weightUnit)) : "" });
  }

  // Steps off the canonical stored kg (full precision), not off the
  // already-rounded `displayWeight` — basing the next tap's math on a
  // rounded display value compounds rounding error tap over tap (see
  // SetRow.tsx's stepWeight for the same fix and fuller explanation).
  function stepWeight(direction: 1 | -1) {
    const deltaKg = weightUnit === "kg" ? weightStep : toStoredWeight(weightStep, "lbs") - toStoredWeight(0, "lbs");
    const currentKg = set.fixedWeight ? Number(set.fixedWeight) : 0;
    const nextKg = Math.max(0, Math.round((currentKg + direction * deltaKg) * 100) / 100);
    onChange({ fixedWeight: String(nextKg) });
  }

  function handleSelectType(type: SetType) {
    onChange({
      isWarmup: type === "warmup",
      isDropset: type === "dropset",
      isAmrap: type === "amrap",
    });
    setTypeSheetOpen(false);
  }

  return (
    <>
      <SwipeToDelete onDelete={() => deletable && onDelete()} compact>
        <div
          className="grid items-center gap-1.5 p-1.5 rounded-xl"
          style={{
            gridTemplateColumns: "18px 24px minmax(0,1fr) minmax(0,1fr)",
            background: highlight === "met" ? "color-mix(in oklab, var(--neon) 12%, transparent)" : highlight === "missed" ? "color-mix(in oklab, var(--danger) 12%, transparent)" : undefined,
          }}
        >
          <span
            onPointerDown={onDragPointerDown}
            aria-label="Drag to reorder set"
            className="flex items-center justify-center h-11"
            style={{ color: "var(--color-neutral-600)", touchAction: "none" }}
          >
            <DotsSixVertical size={14} weight="bold" />
          </span>

          <button
            onClick={() => setTypeSheetOpen(true)}
            className="flex flex-col items-center justify-center gap-0.5"
            aria-label="Choose set type (normal / warmup / dropset / AMRAP)"
            title="Choose set type"
          >
            <span
              className="text-[15px] font-bold text-center"
              style={{ color: set.isWarmup ? "var(--color-accent)" : set.isDropset ? "var(--danger)" : "var(--color-neutral-400)" }}
            >
              {set.isWarmup ? "W" : set.isDropset ? "D" : displayNumber}
            </span>
            {set.isAmrap && (
              <span className="text-[8px]" style={{ color: "var(--color-accent)" }}>
                AMRAP
              </span>
            )}
          </button>

          <div className="flex items-center h-11 rounded-xl" style={{ background: "var(--color-neutral-900)" }}>
            <button onClick={() => stepWeight(-1)} aria-label="Less weight" className="w-7 h-full flex items-center justify-center" style={{ color: "var(--color-neutral-400)" }}>
              <Minus size={13} />
            </button>
            <button
              type="button"
              onClick={() => setWheelField("weight")}
              aria-label="Set weight"
              className="flex-1 min-w-0 flex flex-col items-center"
            >
              <span className="w-full text-center text-[17px] font-semibold truncate" style={{ fontFamily: "var(--font-display)", color: displayWeight != null ? "var(--color-text)" : "var(--color-neutral-600)" }}>
                {displayWeight ?? "-"}
              </span>
              <span className="text-[9px] tracking-[0.08em] uppercase" style={{ color: "var(--color-neutral-600)" }}>
                {weightUnit}
              </span>
            </button>
            <button onClick={() => stepWeight(1)} aria-label="More weight" className="w-7 h-full flex items-center justify-center" style={{ color: "var(--color-neutral-400)" }}>
              <Plus size={13} />
            </button>
          </div>

          <div className="flex items-center h-11 rounded-xl" style={{ background: "var(--color-neutral-900)" }}>
            <button onClick={() => onChange({ targetReps: Math.max(0, set.targetReps - repsStep) })} aria-label="Fewer reps" className="w-7 h-full flex items-center justify-center" style={{ color: "var(--color-neutral-400)" }}>
              <Minus size={13} />
            </button>
            <button
              type="button"
              onClick={() => setWheelField("reps")}
              aria-label="Set reps"
              className="flex-1 min-w-0 flex flex-col items-center"
            >
              <span className="w-full text-center text-[17px] font-semibold truncate" style={{ fontFamily: "var(--font-display)", color: "var(--color-text)" }}>
                {isTimed ? formatSeconds(set.targetReps) : set.targetReps}
              </span>
              <span className="text-[9px] tracking-[0.08em] uppercase" style={{ color: "var(--color-neutral-600)" }}>
                {isTimed ? "time" : "reps"}
              </span>
            </button>
            <button onClick={() => onChange({ targetReps: set.targetReps + repsStep })} aria-label="More reps" className="w-7 h-full flex items-center justify-center" style={{ color: "var(--color-neutral-400)" }}>
              <Plus size={13} />
            </button>
          </div>

        </div>
        {rpe != null && (
          <div className="grid gap-1.5 px-1.5 -mt-1 pb-1" style={{ gridTemplateColumns: "18px 24px minmax(0,1fr) minmax(0,1fr)" }}>
            <span />
            <span />
            <span
              className="col-span-2 text-center text-[11px] font-medium"
              style={{ color: rpe >= 9 ? "var(--danger)" : rpe >= 7.5 ? "var(--color-accent)" : "var(--color-neutral-500)" }}
            >
              ~RPE {rpe} for them
            </span>
          </div>
        )}
      </SwipeToDelete>

      {wheelField === "weight" && (
        <NumberWheelPicker
          title="Set weight"
          unitLabel={weightUnit}
          min={0}
          max={weightUnit === "kg" ? 500 : 1100}
          step={weightUnit === "kg" ? 0.5 : 1}
          major={weightUnit === "kg" ? 10 : 20}
          mid={weightUnit === "kg" ? 2 : 5}
          // Was 4px — too tight to land precisely on a 0.5kg tick by touch,
          // same fix as SetRow.tsx's live-logging weight picker.
          tickGap={9}
          initialValue={displayWeight ?? 0}
          thresholdId={`weight-${weightUnit}`}
          onDone={(v) => {
            setWeight(v);
            setWheelField(null);
          }}
          onCancel={() => setWheelField(null)}
        />
      )}
      {wheelField === "reps" && (
        <NumberWheelPicker
          title={isTimed ? "Target hold time" : "Target reps"}
          unitLabel={isTimed ? "sec" : undefined}
          min={0}
          max={repsMax}
          thresholdId={isTimed ? "reps-timed" : LOW_MAX_REPS_EQUIPMENT.has(equipment?.toLowerCase() ?? "") ? "reps-low" : "reps-high"}
          step={isTimed ? 5 : 1}
          major={isTimed ? 60 : 5}
          initialValue={set.targetReps}
          onDone={(v) => {
            onChange({ targetReps: v });
            setWheelField(null);
          }}
          onCancel={() => setWheelField(null)}
        />
      )}
      {typeSheetOpen && (
        <SetTypeSheet
          onSelect={handleSelectType}
          onRemove={() => {
            if (deletable) onDelete();
            setTypeSheetOpen(false);
          }}
          onClose={() => setTypeSheetOpen(false)}
        />
      )}
    </>
  );
}

// One line under a highlighted set row: a small label plus two boxes, same
// weight-then-reps visual shape as RoutineSetRow's own editable fields above
// — "Target" always neutral, "Logged" tinted to match the row's highlight.
function LastWeekStatRow({
  label,
  weightKg,
  reps,
  isTimed,
  weightUnit,
  tint,
}: {
  label: string;
  weightKg: number | null;
  reps: number;
  isTimed: boolean;
  weightUnit: WeightUnit;
  tint?: "met" | "missed";
}) {
  const boxColor = tint === "met" ? "color-mix(in oklab, var(--neon) 16%, var(--color-neutral-900))" : tint === "missed" ? "color-mix(in oklab, var(--danger) 16%, var(--color-neutral-900))" : "var(--color-neutral-900)";
  const textColor = tint === "met" ? "var(--neon)" : tint === "missed" ? "var(--danger)" : "var(--color-text)";
  return (
    <div className="flex items-center gap-1.5">
      <span className="w-[42px] shrink-0 text-[10px] font-semibold" style={{ color: "var(--color-neutral-600)" }}>
        {label}
      </span>
      <div className="flex-1 min-w-0 flex items-center justify-center h-7 rounded-lg" style={{ background: boxColor }}>
        <span className="text-xs font-semibold" style={{ color: textColor }}>
          {weightKg != null ? `${toDisplayWeight(weightKg, weightUnit)}${weightUnit}` : "-"}
        </span>
      </div>
      <div className="flex-1 min-w-0 flex items-center justify-center h-7 rounded-lg" style={{ background: boxColor }}>
        <span className="text-xs font-semibold" style={{ color: textColor }}>
          {isTimed ? formatSeconds(reps) : `${reps} reps`}
        </span>
      </div>
    </div>
  );
}

export default function CreateRoutine() {
  const navigate = useNavigate();
  const hasFloatingBar = useActiveWorkoutBar();
  const location = useLocation();
  const { confirm, dialog } = useConfirm();
  const { weightUnit } = useUserUnits();
  const { id: editId } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  // Admin-only coaching flow (BodybuildingHub -> AdminUserDetail -> "Create
  // split") — building a brand-new routine under a CLIENT's account instead
  // of the admin's own, and setting it as that client's active Bodybuilding
  // plan once saved. Server-side, the userId override is silently ignored
  // for a non-admin caller, so this query param alone grants nothing.
  const forUserId = searchParams.get("forUserId");
  const forUserName = (location.state as { forUserName?: string } | null)?.forUserName ?? null;
  const [importOpen, setImportOpen] = useState(false);
  // The client's own PRs, keyed by exerciseId — only fetched in the coaching
  // flow (forUserId set), feeds each set row's "~RPE for them" display so a
  // coach can see roughly how hard a prescribed weight/reps will land based
  // on what the client has actually logged for that exercise before.
  const [clientRepMaxes, setClientRepMaxes] = useState<Map<string, number>>(new Map());
  // Coaching flow, editing an existing split only — the most recently
  // *closed* week's set-by-set results, looked up per set row below (green
  // highlight = hit target, red = didn't) so adjustments to next week's
  // numbers are based on what the client actually did, not a guess (see
  // summarizeLastClosedBbWeek/getLastWeekSet).
  const [lastWeekSummary, setLastWeekSummary] = useState<BbLastWeekSummary | null>(null);
  const addingExerciseDraftKey = `routine-adding-exercise:${editId ?? "new"}`;
  const restoredAddingExercise = loadDraft<{ dayIndex: number }>(addingExerciseDraftKey);
  // "Add exercises" now navigates to the same dedicated picker route the
  // live workout uses (/workout/library/pick) and back — a real unmount/
  // remount of this whole page. For a brand-new routine that's always safe
  // to restore from the draft. For an EDIT, a stale draft from some earlier
  // abandoned edit could silently clobber a fresh server fetch, so it's only
  // trusted when `restoredAddingExercise` is also present — i.e. we're
  // actually returning from that round trip, not just opening the page cold.
  const routineDraftKey = editId ? `routine-draft:edit:${editId}` : "routine-draft:new";
  const restoredRoutine =
    !editId || restoredAddingExercise
      ? loadDraft<{ name: string; description: string; days: DraftDay[]; blockWeeks?: number | null }>(routineDraftKey)
      : null;
  const [name, setName] = useState(restoredRoutine?.name ?? "");
  const [description, setDescription] = useState(restoredRoutine?.description ?? "");
  // Coaching "block" option (see Program.blockWeeks's schema comment) — null
  // = flat/indefinite, today's default for everything. Only surfaced in the
  // UI for the coaching flow (forUserId set); a non-coaching split always
  // saves with blockWeeks: null regardless of this state.
  const [blockWeeks, setBlockWeeks] = useState<number | null>(restoredRoutine?.blockWeeks ?? null);
  const nameWarning = useCharLimitWarning(name, NAME_MAX_LENGTH);
  const descriptionWarning = useCharLimitWarning(description, NOTES_MAX_LENGTH);
  // Day labels are per-day, so this is keyed by day index same as
  // notesWarningKey below, instead of one hook per day.
  const [dayLabelWarningIndex, setDayLabelWarningIndex] = useState<number | null>(null);
  const [days, setDays] = useState<DraftDay[]>(restoredRoutine?.days ?? [{ label: "Day 1", exercises: [], activities: [] }]);
  const [activeDayIndex, setActiveDayIndex] = useState(restoredAddingExercise?.dayIndex ?? 0);
  const [replacingExercise, setReplacingExercise] = useState<{ dayIndex: number; exIndex: number } | null>(null);
  const [movingExercise, setMovingExercise] = useState<{ dayIndex: number; exIndex: number } | null>(null);
  const [editingRestFor, setEditingRestFor] = useState<{ dayIndex: number; exIndex: number } | null>(null);
  const [editingRestForAllInDay, setEditingRestForAllInDay] = useState(false);
  // { [exerciseId]: seconds } — fetched once so the current rest time can
  // show directly on each exercise row instead of only being readable by
  // opening "Set rest time" from its menu. forUserId-aware like everything
  // else here: a coach sees the CLIENT's rest times, not their own.
  const [restDefaults, setRestDefaults] = useState<Record<string, number>>({});
  const [editingActivityTimeFor, setEditingActivityTimeFor] = useState<{ dayIndex: number; aIndex: number } | null>(null);
  // Which exercise's notes box is showing the "character limit reached"
  // nudge, keyed by "dayIndex-exIndex" since several of these boxes exist at
  // once across the routine.
  const [notesWarningKey, setNotesWarningKey] = useState<string | null>(null);
  const [addingActivity, setAddingActivity] = useState(false);
  const [addingActivityForAllDays, setAddingActivityForAllDays] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Skip the server re-fetch below when we've just restored local draft
  // state from the exercise-picker round trip — otherwise it would
  // immediately overwrite the just-picked exercises with the pre-edit
  // server copy.
  const [loading, setLoading] = useState(!!editId && !restoredAddingExercise);
  const scrollRestoredRef = useRef(false);

  // Drag-to-reorder exercises within the active day — purely local draft
  // state (no API calls mid-drag, unlike ActiveSession's version of this),
  // so a drop just reorders the `exercises` array directly. `exDragOrder` is
  // the array of ORIGINAL indices in their live-reordered order; `null` means
  // "use the array's own order" (the normal, non-dragging state).
  const [draggingExIndex, setDraggingExIndex] = useState<number | null>(null);
  const [exDragOrder, setExDragOrder] = useState<number[] | null>(null);
  const exDragStateRef = useRef<{ exIndex: number } | null>(null);
  const exRowRefs = useRef(new Map<number, HTMLElement>());

  // Same drag-to-reorder idea, applied to the day tabs themselves. Unlike
  // the exercise/set lists above (a single vertical stack, so "target slot"
  // is just delta-Y / row height), the day tabs are a wrapping flex row —
  // a long split wraps onto a second line, where axis math breaks down. See
  // handleDayDragPointerDown for the "closest tab center" approach used
  // instead.
  const [draggingDayIndex, setDraggingDayIndex] = useState<number | null>(null);
  const [dayDragOrder, setDayDragOrder] = useState<number[] | null>(null);
  const dayDragStateRef = useRef<{ dayIndex: number } | null>(null);
  const dayTabRefs = useRef(new Map<number, HTMLElement>());

  // Same drag-to-reorder pattern, one level down: sets within a single
  // exercise. Scoped per-exercise (keyed by exIndex) rather than one shared
  // slot, since only one exercise's sets can be mid-drag at a time but the
  // row refs/order need to not collide with whichever exercise it is.
  const [draggingSet, setDraggingSet] = useState<{ exIndex: number; setIndex: number } | null>(null);
  const [setDragOrder, setSetDragOrder] = useState<{ exIndex: number; order: number[] } | null>(null);
  const setDragStateRef = useRef<{ exIndex: number; setIndex: number } | null>(null);
  const setRowRefs = useRef(new Map<string, HTMLElement>());

  // Each exercise row's full sets editor makes the list tall, which is what
  // made dragging to reorder across more than 2-3 exercises hard to land
  // precisely — collapsing a row down to just its header (image/name) while
  // you're not actively editing its sets gives the drag handle much more
  // room to work with. Tracked as the set of EXPANDED rows (default: none,
  // i.e. everything starts collapsed) rather than collapsed ones, so a fresh
  // or freshly-loaded-for-edit routine opens fully collapsed without having
  // to pre-populate every existing exercise's key up front. Keyed by
  // "dayIndex-exIndex" so expanding one exercise doesn't also expand
  // whatever happens to share that index in another day.
  const [expandedEx, setExpandedEx] = useState<Set<string>>(new Set());

  // Arriving from Block Health's "Adjust in split" button — jump straight to
  // the exercise the coach was just looking numbers up for, instead of
  // making them hunt through every day to find it again.
  const [pendingFocusExerciseId, setPendingFocusExerciseId] = useState<string | null>(
    (location.state as { focusExerciseId?: string } | null)?.focusExerciseId ?? null
  );
  const focusExIndexRef = useRef<number | null>(null);
  useEffect(() => {
    if (loading || !pendingFocusExerciseId) return;
    for (let d = 0; d < days.length; d++) {
      const exIndex = days[d].exercises.findIndex((ex) => ex.exercise.id === pendingFocusExerciseId);
      if (exIndex !== -1) {
        setActiveDayIndex(d);
        setExpandedEx((prev) => new Set(prev).add(`${d}-${exIndex}`));
        focusExIndexRef.current = exIndex;
        break;
      }
    }
    setPendingFocusExerciseId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, pendingFocusExerciseId, days]);
  useEffect(() => {
    if (focusExIndexRef.current == null) return;
    const el = exRowRefs.current.get(focusExIndexRef.current);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      focusExIndexRef.current = null;
    }
  }, [activeDayIndex, expandedEx]);

  function toggleExCollapsed(dayIndex: number, exIndex: number) {
    const key = `${dayIndex}-${exIndex}`;
    setExpandedEx((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  useEffect(() => {
    setExDragOrder(null);
    setDraggingExIndex(null);
  }, [activeDayIndex]);

  // `restoredAddingExercise` is only meant to steer this one mount (which day
  // to land back on) — clear it right away so backing out of the picker
  // without picking anything doesn't leave it sitting in sessionStorage,
  // which would make every future visit to this edit page wrongly think
  // it's mid-round-trip and skip the real server fetch (see the save-draft
  // effect above).
  useEffect(() => {
    if (restoredAddingExercise) clearDraft(addingExerciseDraftKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Picks up exercises handed back by the dedicated picker route
  // (/workout/library/pick), the same system the live workout uses — see the
  // "Add exercises" button below, which navigates there instead of opening
  // an inline picker. `restoredAddingExercise`'s dayIndex (read into
  // `activeDayIndex` above) is what makes sure they land on the right day.
  useEffect(() => {
    const state = location.state as { pickedExerciseIds?: string[]; pickedExercises?: Exercise[] } | null;
    if (!state?.pickedExercises?.length && !state?.pickedExerciseIds?.length) return;
    if (state.pickedExercises?.length) addExercisesToDay(state.pickedExercises);
    clearDraft(addingExerciseDraftKey);
    // Keep the query string (?forUserId=... for the admin "build a client's
    // split" flow) — this used to drop it, same bug as the picker's own
    // returnTo above.
    navigate(location.pathname + location.search, { replace: true, state: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state]);

  // Survives a hard refresh (new-routine flow) or the exercise-picker round
  // trip (edit flow, gated at restore time above) — see restoredRoutine.
  // Skipped while the server fetch is still in flight (edit flow) — saving
  // here before it resolves would snapshot the still-blank placeholder
  // state, and a later round trip would then restore THAT instead of the
  // real split (what happened to BOK's split: "Add exercises" tapped before
  // the fetch finished wrote a blank draft that every reload kept restoring).
  useEffect(() => {
    if (loading) return;
    saveDraft(routineDraftKey, { name, description, days, blockWeeks });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routineDraftKey, name, description, days, blockWeeks, loading]);

  // Coaching flow only — whenever the set of exercises actually used in the
  // split changes, (re-)fetch the client's PRs for exactly those exercises,
  // so a newly-added exercise's RPE display doesn't wait on anything else.
  const exerciseIdsKey = days.flatMap((d) => d.exercises.map((ex) => ex.exercise.id)).join(",");
  useEffect(() => {
    if (!forUserId || !exerciseIdsKey) {
      setClientRepMaxes(new Map());
      return;
    }
    getAdminUserRepMaxes(forUserId, exerciseIdsKey.split(","))
      .then((rows) => setClientRepMaxes(new Map(rows.filter((r) => r.oneRM != null).map((r) => [r.exerciseId, r.oneRM as number]))))
      .catch(() => {});
  }, [forUserId, exerciseIdsKey]);

  useEffect(() => {
    (forUserId ? getAdminUserExerciseRestDefaults(forUserId) : getExerciseRestDefaults())
      .then(setRestDefaults)
      .catch(() => {});
  }, [forUserId]);

  useEffect(() => {
    if (!forUserId || !editId) {
      setLastWeekSummary(null);
      return;
    }
    Promise.all([getProgram(editId), getAdminUserSessions(forUserId, { programId: editId })])
      .then(([program, sessions]) => setLastWeekSummary(summarizeLastClosedBbWeek(program, sessions)))
      .catch(() => setLastWeekSummary(null));
  }, [forUserId, editId]);

  // Restores scroll position after returning from "View in library" on an
  // exercise row — a real route change, so this page unmounts/remounts.
  useEffect(() => {
    if (scrollRestoredRef.current || loading) return;
    scrollRestoredRef.current = true;
    const y = consumeReturnScroll();
    if (y) requestAnimationFrame(() => window.scrollTo(0, y));
  }, [loading]);

  useEffect(() => {
    if (!editId || restoredAddingExercise) return;
    (async () => {
      try {
        const program = await getProgram(editId);
        if (program.type !== "custom") {
          setError("Only custom splits can be edited.");
          return;
        }
        const converted = programToDraft(program);
        setName(converted.name);
        setDescription(converted.description);
        if (converted.days.length > 0) setDays(converted.days);
        setBlockWeeks(converted.blockWeeks);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setLoading(false);
      }
    })();
  }, [editId]);

  // Importing a split (mine or the client's) copies it into the builder for
  // further editing — it's never a direct assign, so the admin always
  // reviews/tweaks before saving. Overwrites whatever's currently drafted,
  // so it's guarded behind a confirm once anything's actually been entered.
  async function handleImportPick(program: ProgramDetail) {
    const hasContent = name.trim().length > 0 || days.some((d) => d.exercises.length > 0);
    if (hasContent) {
      const ok = await confirm(`Replace the current draft with "${program.name}"? Anything typed so far will be lost.`, "Replace");
      if (!ok) return;
    }
    const converted = programToDraft(program);
    setName(converted.name);
    setDescription(converted.description);
    setDays(converted.days.length > 0 ? converted.days : [{ label: "Day 1", exercises: [], activities: [] }]);
    setActiveDayIndex(0);
    setBlockWeeks(converted.blockWeeks);
    setImportOpen(false);
  }

  function addDay() {
    setDays((prev) => [...prev, { label: `Day ${prev.length + 1}`, exercises: [], activities: [] }]);
    setActiveDayIndex(days.length);
  }

  async function removeDay(index: number) {
    const ok = await confirm("Are you sure you want to remove this day from the split?");
    if (!ok) return;
    setDays((prev) => prev.filter((_, i) => i !== index));
    setActiveDayIndex(0);
  }

  function updateDayLabel(index: number, label: string) {
    setDays((prev) => prev.map((d, i) => (i === index ? { ...d, label } : d)));
  }

  function addExercisesToDay(exercises: Exercise[]) {
    setDays((prev) =>
      prev.map((d, i) => {
        if (i !== activeDayIndex) return d;
        const existingIds = new Set(d.exercises.map((ex) => ex.exercise.id));
        const additions = exercises
          .filter((ex) => !existingIds.has(ex.id))
          .map((exercise) => ({ exercise, sets: defaultDraftSets(exercise.isTimed), notes: "" }));
        return { ...d, exercises: [...d.exercises, ...additions] };
      })
    );
  }

  function addActivityToDay(activity: ActivityDto, targetDurationSec: number | null) {
    setDays((prev) =>
      prev.map((d, i) => {
        if (i !== activeDayIndex) return d;
        if (d.activities.some((a) => a.activity.id === activity.id)) return d;
        return { ...d, activities: [...d.activities, { activity, targetDurationSec }] };
      })
    );
    setAddingActivity(false);
  }

  // Bulk counterpart to addActivityToDay — same "to all" idea as
  // addWarmupToAllInDay below, just across days instead of across an
  // existing day's exercises. Skips any day that already has this activity
  // rather than erroring, same dedup rule addActivityToDay already applies
  // per day.
  function addActivityToAllDays(activity: ActivityDto, targetDurationSec: number | null) {
    setDays((prev) =>
      prev.map((d) => (d.activities.some((a) => a.activity.id === activity.id) ? d : { ...d, activities: [...d.activities, { activity, targetDurationSec }] }))
    );
    setAddingActivityForAllDays(false);
  }

  function updateActivityTargetTime(dayIndex: number, activityIndex: number, targetDurationSec: number | null) {
    setDays((prev) =>
      prev.map((d, i) =>
        i === dayIndex
          ? { ...d, activities: d.activities.map((a, j) => (j === activityIndex ? { ...a, targetDurationSec } : a)) }
          : d
      )
    );
  }

  async function removeActivityFromDay(dayIndex: number, activityIndex: number) {
    const name = days[dayIndex]?.activities[activityIndex]?.activity.name ?? "this activity";
    const ok = await confirm(`Are you sure you want to remove ${name} from this day?`);
    if (!ok) return;
    setDays((prev) =>
      prev.map((d, i) => (i === dayIndex ? { ...d, activities: d.activities.filter((_, j) => j !== activityIndex) } : d))
    );
  }

  // Each set can have its own reps/weight (e.g. a pyramid) — these operate on
  // one set within one exercise rather than the whole exercise at once.
  function addSetToExercise(dayIndex: number, exIndex: number) {
    setDays((prev) =>
      prev.map((d, i) =>
        i === dayIndex
          ? {
              ...d,
              exercises: d.exercises.map((ex, j) => {
                if (j !== exIndex) return ex;
                const last = ex.sets[ex.sets.length - 1];
                const newSet = last ? { ...last } : blankDraftSet(ex.exercise.isTimed);
                return { ...ex, sets: newSet.isWarmup ? sortWarmupFirst([...ex.sets, newSet]) : [...ex.sets, newSet] };
              }),
            }
          : d
      )
    );
  }

  async function removeSetFromExercise(dayIndex: number, exIndex: number, setIndex: number) {
    const ok = await confirm("Are you sure you want to remove this set?");
    if (!ok) return;
    setDays((prev) =>
      prev.map((d, i) =>
        i === dayIndex
          ? {
              ...d,
              exercises: d.exercises.map((ex, j) =>
                j === exIndex && ex.sets.length > 1
                  ? { ...ex, sets: ex.sets.filter((_, k) => k !== setIndex) }
                  : ex
              ),
            }
          : d
      )
    );
  }

  function updateExerciseNotes(dayIndex: number, exIndex: number, notes: string) {
    setDays((prev) =>
      prev.map((d, i) =>
        i === dayIndex ? { ...d, exercises: d.exercises.map((ex, j) => (j === exIndex ? { ...ex, notes } : ex)) } : d
      )
    );
  }

  function updateSet(dayIndex: number, exIndex: number, setIndex: number, patch: Partial<DraftSet>) {
    setDays((prev) =>
      prev.map((d, i) =>
        i === dayIndex
          ? {
              ...d,
              exercises: d.exercises.map((ex, j) => {
                if (j !== exIndex) return ex;
                const updated = ex.sets.map((s, k) => (k === setIndex ? { ...s, ...patch } : s));
                return { ...ex, sets: "isWarmup" in patch ? sortWarmupFirst(updated) : updated };
              }),
            }
          : d
      )
    );
  }

  // "Add warmup to all" — one tap adds a warmup set to the front of every
  // exercise on the current day that doesn't already start with one,
  // instead of tapping "Add set" + cycling its type for each exercise by
  // hand. Scoped to the active day only, not the whole split.
  function addWarmupToAllInDay(dayIndex: number) {
    setDays((prev) =>
      prev.map((d, i) =>
        i === dayIndex
          ? {
              ...d,
              exercises: d.exercises.map((ex) =>
                ex.sets[0]?.isWarmup ? ex : { ...ex, sets: [{ ...blankDraftSet(ex.exercise.isTimed), isWarmup: true }, ...ex.sets] }
              ),
            }
          : d
      )
    );
  }

  // The button's own counterpart — strips every warmup-flagged set from
  // every exercise on the day (never leaving an exercise with zero sets,
  // in the unlikely case every set on it was marked warmup).
  function removeWarmupFromAllInDay(dayIndex: number) {
    setDays((prev) =>
      prev.map((d, i) =>
        i === dayIndex
          ? {
              ...d,
              exercises: d.exercises.map((ex) => {
                const nonWarmup = ex.sets.filter((s) => !s.isWarmup);
                return nonWarmup.length > 0 ? { ...ex, sets: nonWarmup } : ex;
              }),
            }
          : d
      )
    );
  }

  // rAF-throttled, direct-DOM-transform drag — see ActiveSession's identical
  // fix for why: calling `setExDragOrder` (a full re-render of every row in
  // the day) on EVERY raw pointermove event, which fires far faster than the
  // screen can paint, was enough dropped frames to read as "the drag isn't
  // smooth, it blocks/stalls partway through". Now the expensive reorder only
  // happens when the target slot actually changes.
  function handleExDragPointerDown(exIndex: number, e: React.PointerEvent) {
    e.stopPropagation();
    e.preventDefault();
    if (exDragStateRef.current) return;
    const pointerId = e.pointerId;
    const order = activeDay.exercises.map((_, i) => i);
    const index = order.indexOf(exIndex);
    const elOrNull = exRowRefs.current.get(exIndex);
    if (!elOrNull || index < 0) return;
    const el: HTMLElement = elOrNull;

    const startRect = el.getBoundingClientRect();
    const neighborIdx = order[index + 1] ?? order[index - 1];
    const neighborEl = neighborIdx != null ? exRowRefs.current.get(neighborIdx) : undefined;
    const slotHeight = neighborEl ? Math.abs(neighborEl.getBoundingClientRect().top - startRect.top) || startRect.height + 8 : startRect.height + 8;
    const startOrder = order;
    const n = startOrder.length;
    const posOrder = startOrder.map((_, i) => i); // indices into startOrder, in current visual order
    let currentSlot = index;

    exDragStateRef.current = { exIndex };
    setDraggingExIndex(exIndex);
    const startY = e.clientY;
    let latestY = e.clientY;
    let rafId: number | null = null;
    // See ActiveSession's identical drag handler for why: a deadzone below
    // this many px of movement stops touch jitter on a plain tap from
    // crossing the rounding boundary and committing a one-slot reorder, and
    // slot math anchors to the Y position at the moment of arming rather
    // than an absolute-position snapshot taken before the touch started.
    const DRAG_ARM_PX = 8;
    let armed = false;
    let armY = 0;

    el.style.transition = "none";
    el.style.zIndex = "10";
    el.style.position = "relative";
    el.style.boxShadow = "var(--shadow-md)";

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function processFrame() {
      rafId = null;
      if (!exDragStateRef.current) return;
      const y = latestY;
      if (!armed) {
        if (Math.abs(y - startY) < DRAG_ARM_PX) {
          el.style.transform = `translateY(${y - startY}px) scale(1.02)`;
          return;
        }
        armed = true;
        armY = y;
      }
      let desiredSlot = index + Math.round((y - armY) / slotHeight);
      if (desiredSlot < 0) desiredSlot = 0;
      if (desiredSlot > n - 1) desiredSlot = n - 1;

      if (desiredSlot !== currentSlot) {
        const originalIdx = posOrder[currentSlot];
        posOrder.splice(currentSlot, 1);
        posOrder.splice(desiredSlot, 0, originalIdx);
        currentSlot = desiredSlot;
        setExDragOrder(posOrder.map((i) => startOrder[i]));
      }

      const committedShift = (currentSlot - index) * slotHeight;
      el.style.transform = `translateY(${y - startY - committedShift}px) scale(1.02)`;
    }

    function onMove(ev: PointerEvent) {
      if (ev.pointerId !== pointerId || !exDragStateRef.current) return;
      ev.preventDefault();
      latestY = ev.clientY;
      if (rafId == null) rafId = requestAnimationFrame(processFrame);
    }

    function onUp(ev: PointerEvent) {
      if (ev.pointerId !== pointerId) return;
      exDragStateRef.current = null;
      if (rafId != null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      setDraggingExIndex(null);
      document.body.style.overflow = prevOverflow;
      el.style.transition = "none";
      el.style.transform = "";
      el.style.boxShadow = "";
      el.style.position = "";
      el.style.zIndex = "";
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);

      const finalOrder = posOrder.map((i) => startOrder[i]);
      setExDragOrder(null);
      setDays((prev) =>
        prev.map((d, i) => (i === activeDayIndex ? { ...d, exercises: finalOrder.map((idx) => d.exercises[idx]) } : d))
      );
    }

    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  // Reorders the day tabs. Pointer moves in 2D here (translate by raw dx/dy,
  // no axis-locked slot math like the exercise/set drags above) — on every
  // frame, finds whichever OTHER tab's rendered center the pointer is
  // currently closest to and swaps there. That works the same whether the
  // tabs sit on one line or wrap onto a second, since it reads real
  // positions off the DOM instead of assuming a fixed row height/direction.
  function handleDayDragPointerDown(dayIndex: number, e: React.PointerEvent) {
    if (dayDragStateRef.current) return;
    const pointerId = e.pointerId;
    const order = days.map((_, i) => i);
    const index = order.indexOf(dayIndex);
    const elOrNull = dayTabRefs.current.get(dayIndex);
    if (!elOrNull || index < 0) return;
    const el: HTMLElement = elOrNull;

    const posOrder = order.map((_, i) => i); // indices into `order`, in current visual order
    let currentSlot = index;

    const startX = e.clientX;
    const startY = e.clientY;
    let latestX = e.clientX;
    let latestY = e.clientY;
    let rafId: number | null = null;
    let prevOverflow = "";
    // This fires from a pointerdown on the WHOLE tab (not a dedicated grip —
    // see the render below for why), which also carries the tap-to-select
    // button. A plain tap must still reach that button's onClick normally,
    // so nothing here commits to "this is a drag" — no preventDefault, no
    // drag state, no visual change — until real movement proves it isn't a
    // tap. Same ~8px deadzone the exercise/set drags use, just checked in
    // 2D instead of one axis.
    const DRAG_ARM_PX = 8;
    let armed = false;

    function arm() {
      armed = true;
      dayDragStateRef.current = { dayIndex };
      setDraggingDayIndex(dayIndex);
      // `position: relative` (what the exercise/set drags above use) keeps
      // the element IN normal flex flow — so the moment a reorder swap
      // commits mid-drag, its own flow slot jumps to the new position,
      // while the translate offset is still measured from the original
      // pointerdown point. The two didn't agree, so the tab visibly
      // snapped every time a swap landed. Pulling it fully out of flow
      // with `fixed`, pinned to its CURRENT on-screen rect, means its base
      // position never moves on its own — only the translate (driven
      // purely by raw pointer delta) does, so it tracks the finger with no
      // jump while the other tabs instantly close the gap around it.
      const r = el.getBoundingClientRect();
      el.style.transition = "none";
      el.style.zIndex = "10";
      el.style.position = "fixed";
      el.style.left = `${r.left}px`;
      el.style.top = `${r.top}px`;
      el.style.width = `${r.width}px`;
      el.style.boxShadow = "var(--shadow-md)";
      prevOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }

    function processFrame() {
      rafId = null;
      if (!armed) return;
      el.style.transform = `translate(${latestX - startX}px, ${latestY - startY}px) scale(1.04)`;

      let closestSlot = currentSlot;
      let closestDist = Infinity;
      for (let slot = 0; slot < order.length; slot++) {
        const originalIdx = posOrder[slot];
        if (originalIdx === dayIndex) continue;
        const otherEl = dayTabRefs.current.get(originalIdx);
        if (!otherEl) continue;
        const r = otherEl.getBoundingClientRect();
        const dist = Math.hypot(latestX - (r.left + r.width / 2), latestY - (r.top + r.height / 2));
        if (dist < closestDist) {
          closestDist = dist;
          closestSlot = slot;
        }
      }
      if (closestSlot !== currentSlot) {
        const originalIdx = posOrder[currentSlot];
        posOrder.splice(currentSlot, 1);
        posOrder.splice(closestSlot, 0, originalIdx);
        currentSlot = closestSlot;
        setDayDragOrder(posOrder.map((i) => order[i]));
      }
    }

    function onMove(ev: PointerEvent) {
      if (ev.pointerId !== pointerId) return;
      latestX = ev.clientX;
      latestY = ev.clientY;
      if (!armed) {
        if (Math.hypot(latestX - startX, latestY - startY) < DRAG_ARM_PX) return;
        arm();
      }
      ev.preventDefault();
      if (rafId == null) rafId = requestAnimationFrame(processFrame);
    }

    function onUp(ev: PointerEvent) {
      if (ev.pointerId !== pointerId) return;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (!armed) return; // a plain tap — let the button's own click fire normally
      ev.preventDefault();
      dayDragStateRef.current = null;
      if (rafId != null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      setDraggingDayIndex(null);
      document.body.style.overflow = prevOverflow;
      el.style.transition = "none";
      el.style.transform = "";
      el.style.boxShadow = "";
      el.style.position = "";
      el.style.zIndex = "";
      el.style.left = "";
      el.style.top = "";
      el.style.width = "";

      const finalOrder = posOrder.map((i) => order[i]);
      setDayDragOrder(null);
      setDays((prev) => finalOrder.map((idx) => prev[idx]));
      // activeDayIndex tracks a POSITION, not a stable day id (days have
      // none) — follow the same day through the reorder instead of leaving
      // the user looking at whatever now sits at their old index.
      setActiveDayIndex((prevActive) => finalOrder.indexOf(prevActive));
    }

    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  // Identical rAF-throttled drag pattern as handleExDragPointerDown, one
  // level down — reorders one exercise's own `sets` array instead of the
  // day's `exercises` array. `activeDayIndex` is fixed for the whole drag
  // (sets never move between exercises or days, only within their own list).
  function handleSetDragPointerDown(exIndex: number, setIndex: number, e: React.PointerEvent) {
    e.stopPropagation();
    e.preventDefault();
    if (setDragStateRef.current) return;
    const pointerId = e.pointerId;
    const sets = activeDay.exercises[exIndex]?.sets ?? [];
    const order = sets.map((_, i) => i);
    const index = order.indexOf(setIndex);
    const elOrNull = setRowRefs.current.get(`${exIndex}-${setIndex}`);
    if (!elOrNull || index < 0) return;
    const el: HTMLElement = elOrNull;

    const startRect = el.getBoundingClientRect();
    const neighborIdx = order[index + 1] ?? order[index - 1];
    const neighborEl = neighborIdx != null ? setRowRefs.current.get(`${exIndex}-${neighborIdx}`) : undefined;
    const slotHeight = neighborEl ? Math.abs(neighborEl.getBoundingClientRect().top - startRect.top) || startRect.height + 4 : startRect.height + 4;
    const startOrder = order;
    const n = startOrder.length;
    const posOrder = startOrder.map((_, i) => i);
    let currentSlot = index;

    setDragStateRef.current = { exIndex, setIndex };
    setDraggingSet({ exIndex, setIndex });
    const startY = e.clientY;
    let latestY = e.clientY;
    let rafId: number | null = null;
    const DRAG_ARM_PX = 8;
    let armed = false;
    let armY = 0;

    el.style.transition = "none";
    el.style.zIndex = "10";
    el.style.position = "relative";
    el.style.boxShadow = "var(--shadow-md)";

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function processFrame() {
      rafId = null;
      if (!setDragStateRef.current) return;
      const y = latestY;
      if (!armed) {
        if (Math.abs(y - startY) < DRAG_ARM_PX) {
          el.style.transform = `translateY(${y - startY}px) scale(1.02)`;
          return;
        }
        armed = true;
        armY = y;
      }
      let desiredSlot = index + Math.round((y - armY) / slotHeight);
      if (desiredSlot < 0) desiredSlot = 0;
      if (desiredSlot > n - 1) desiredSlot = n - 1;

      if (desiredSlot !== currentSlot) {
        const originalIdx = posOrder[currentSlot];
        posOrder.splice(currentSlot, 1);
        posOrder.splice(desiredSlot, 0, originalIdx);
        currentSlot = desiredSlot;
        setSetDragOrder({ exIndex, order: posOrder.map((i) => startOrder[i]) });
      }

      const committedShift = (currentSlot - index) * slotHeight;
      el.style.transform = `translateY(${y - startY - committedShift}px) scale(1.02)`;
    }

    function onMove(ev: PointerEvent) {
      if (ev.pointerId !== pointerId || !setDragStateRef.current) return;
      ev.preventDefault();
      latestY = ev.clientY;
      if (rafId == null) rafId = requestAnimationFrame(processFrame);
    }

    function onUp(ev: PointerEvent) {
      if (ev.pointerId !== pointerId) return;
      setDragStateRef.current = null;
      if (rafId != null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      setDraggingSet(null);
      document.body.style.overflow = prevOverflow;
      el.style.transition = "none";
      el.style.transform = "";
      el.style.boxShadow = "";
      el.style.position = "";
      el.style.zIndex = "";
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);

      const finalOrder = posOrder.map((i) => startOrder[i]);
      setSetDragOrder(null);
      setDays((prev) =>
        prev.map((d, i) =>
          i === activeDayIndex
            ? {
                ...d,
                exercises: d.exercises.map((ex, j) =>
                  j === exIndex ? { ...ex, sets: finalOrder.map((idx) => ex.sets[idx]) } : ex
                ),
              }
            : d
        )
      );
    }

    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  // Moves an exercise slot (with all its sets/notes intact) from one day to
  // another, instead of making the admin remove it and re-add it from
  // scratch on the target day. Appended to the end of the target day's list,
  // same spot a freshly "Add exercises"-ed one would land.
  function moveExerciseToDay(fromDayIndex: number, exIndex: number, toDayIndex: number) {
    setDays((prev) => {
      const moving = prev[fromDayIndex]?.exercises[exIndex];
      if (!moving) return prev;
      return prev.map((d, i) => {
        if (i === fromDayIndex) return { ...d, exercises: d.exercises.filter((_, j) => j !== exIndex) };
        if (i === toDayIndex) return { ...d, exercises: [...d.exercises, moving] };
        return d;
      });
    });
    setMovingExercise(null);
    setActiveDayIndex(toDayIndex);
  }

  // Rest time is an exercise-level default (ExerciseRestDefault), not part of
  // the split's own data — same "last explicitly set wins everywhere this
  // exercise appears" model live workouts already use. In the coaching flow
  // this sets the CLIENT's default, not the admin's own.
  async function handleSaveRest(exerciseId: string, seconds: number) {
    try {
      if (forUserId) await setAdminUserExerciseRestDefault(forUserId, exerciseId, seconds);
      else await setExerciseRestDefault(exerciseId, seconds);
      setRestDefaults((prev) => ({ ...prev, [exerciseId]: seconds }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setEditingRestFor(null);
    }
  }

  // Bulk counterpart, same "to all" idea as addWarmupToAllInDay — one pick
  // instead of opening "Set rest time" per exercise. Scoped to the active
  // day's exercises only (like warmup), not every day in the split (unlike
  // the activity bulk-add, which is genuinely a cross-day habit — a rest
  // time is specific to what's actually being done that day).
  async function handleSaveRestForAllInDay(seconds: number) {
    const exerciseIds = Array.from(new Set(activeDay.exercises.map((ex) => ex.exercise.id)));
    try {
      await Promise.all(exerciseIds.map((id) => (forUserId ? setAdminUserExerciseRestDefault(forUserId, id, seconds) : setExerciseRestDefault(id, seconds))));
      setRestDefaults((prev) => {
        const next = { ...prev };
        for (const id of exerciseIds) next[id] = seconds;
        return next;
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setEditingRestForAllInDay(false);
    }
  }

  async function removeExercise(dayIndex: number, exIndex: number) {
    const name = days[dayIndex]?.exercises[exIndex]?.exercise.name ?? "this exercise";
    const ok = await confirm(`Are you sure you want to remove ${name} from this day?`);
    if (!ok) return;
    setDays((prev) =>
      prev.map((d, i) =>
        i === dayIndex ? { ...d, exercises: d.exercises.filter((_, j) => j !== exIndex) } : d
      )
    );
  }

  // Swaps which exercise a slot points to while keeping its sets/reps/weight
  // untouched — same "keep sets, change exercise" idea as the live-workout swap.
  async function replaceExercise(dayIndex: number, exIndex: number, newExercise: Exercise) {
    const oldName = days[dayIndex]?.exercises[exIndex]?.exercise.name ?? "this exercise";
    const ok = await confirm(`Replace ${oldName} with ${newExercise.name}? Its sets will carry over.`, "Replace");
    if (!ok) return;
    setDays((prev) =>
      prev.map((d, i) =>
        i === dayIndex
          ? { ...d, exercises: d.exercises.map((ex, j) => (j === exIndex ? { ...ex, exercise: newExercise } : ex)) }
          : d
      )
    );
    setReplacingExercise(null);
  }

  async function handleSave() {
    if (!name.trim()) {
      setError("Split name is required");
      return;
    }
    if (days.some((d) => d.exercises.length === 0)) {
      setError("Every day needs at least one exercise");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name,
        description: description || undefined,
        days: days.map((d) => ({
          label: d.label,
          exercises: d.exercises.map((ex) => ({
            exerciseId: ex.exercise.id,
            notes: ex.notes.trim() || undefined,
            sets: ex.sets.map((s) => ({
              targetReps: s.targetReps,
              fixedWeight: s.fixedWeight ? Number(s.fixedWeight) : null,
              isWarmup: s.isWarmup,
              isDropset: s.isDropset,
              isAmrap: s.isAmrap,
            })),
          })),
          activities: d.activities.map((a) => ({
            activityId: a.activity.id,
            targetDurationSec: a.targetDurationSec ?? undefined,
          })),
        })),
        blockWeeks: forUserId ? blockWeeks : null,
      };
      if (editId) {
        await updateCustomProgram(editId, payload);
      } else if (forUserId) {
        const created = await createCustomProgram({ ...payload, userId: forUserId });
        await setUserBodybuildingProgram(forUserId, created.id);
      } else {
        await createCustomProgram(payload);
      }
      clearDraft(routineDraftKey);
      navigate(forUserId ? `/settings/admin/users/${forUserId}` : "/workout/routines");
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  const activeDay = days[activeDayIndex];

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
        <p style={{ color: "var(--color-neutral-500)" }}>Loading…</p>
      </div>
    );
  }

  return (
    <div className={`min-h-screen px-4 ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto flex flex-col gap-4`} style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <div className="flex items-center gap-3 pt-3">
        <BackButton variant="plain" />
        <div className="relative flex items-center gap-1.5">
          <div className="text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
            {editId
              ? forUserId
                ? `Edit ${forUserName ?? "client"}'s Bodybuilding split`
                : "Edit Split"
              : forUserId
                ? `Bodybuilding split for ${forUserName ?? "client"}`
                : "New Split"}
          </div>
          <button
            onClick={() => setShowInfo((v) => !v)}
            aria-label="About splits"
            className="w-5 h-5 rounded-full flex items-center justify-center"
            style={{ color: "var(--color-neutral-500)" }}
          >
            <Info size={14} />
          </button>
          {showInfo && <div onClick={() => setShowInfo(false)} className="fixed inset-0 z-40" />}
          {showInfo && (
            <div
              className="absolute top-full left-0 mt-1 z-50 px-3 py-2 rounded-xl text-xs max-w-[240px] animate-gt-pop"
              style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-md)", color: "var(--color-neutral-300)" }}
            >
              Build a simple custom split: one or more days, each with exercises and target sets/reps.
            </div>
          )}
        </div>
      </div>

      {error && (
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      {forUserId && !editId && (
        <button
          onClick={() => setImportOpen(true)}
          className="w-full h-11 rounded-full text-sm font-semibold flex items-center justify-center gap-1.5"
          style={{ border: "1px dashed var(--color-neutral-700)", color: "var(--color-neutral-400)" }}
        >
          <ArrowsClockwise size={14} /> Import an existing split
        </button>
      )}

      <div className="relative">
        <input
          placeholder="Split name (e.g. Upper/Lower Split)"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={nameWarning.onKeyDown}
          maxLength={NAME_MAX_LENGTH}
          className="w-full h-[46px] px-4 rounded-[14px] text-[15px] outline-none"
          style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)", color: "var(--color-text)" }}
        />
        {nameWarning.warning && <InlineFieldWarning message={`${NAME_MAX_LENGTH} character limit`} onDone={nameWarning.dismiss} />}
      </div>
      <div className="relative">
        <textarea
          placeholder="Description (optional)"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          onKeyDown={descriptionWarning.onKeyDown}
          rows={2}
          maxLength={NOTES_MAX_LENGTH}
          className="w-full px-4 py-3 rounded-[14px] text-sm outline-none resize-none"
          style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)", color: "var(--color-text)" }}
        />
        {descriptionWarning.warning && <InlineFieldWarning message={`${NOTES_MAX_LENGTH} character limit`} onDone={descriptionWarning.dismiss} />}
      </div>

      {forUserId && (
        <div className="rounded-2xl p-3.5 flex items-center justify-between gap-3" style={{ background: "var(--color-surface)" }}>
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-semibold">Block (fixed length)</span>
            <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
              {blockWeeks != null ? "Same days repeat each week, for this many weeks." : "Flat — runs indefinitely until replaced."}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {blockWeeks != null && (
              <div className="flex items-center h-9 rounded-full" style={{ background: "var(--color-neutral-900)" }}>
                <button
                  onClick={() => setBlockWeeks((w) => Math.max(1, (w ?? 5) - 1))}
                  aria-label="Fewer weeks"
                  className="w-8 h-full flex items-center justify-center"
                  style={{ color: "var(--color-neutral-400)" }}
                >
                  <Minus size={13} />
                </button>
                <span className="w-10 text-center text-sm font-semibold">{blockWeeks}w</span>
                <button
                  onClick={() => setBlockWeeks((w) => Math.min(52, (w ?? 5) + 1))}
                  aria-label="More weeks"
                  className="w-8 h-full flex items-center justify-center"
                  style={{ color: "var(--color-neutral-400)" }}
                >
                  <Plus size={13} />
                </button>
              </div>
            )}
            <button
              onClick={() => setBlockWeeks((w) => (w != null ? null : 5))}
              role="switch"
              aria-checked={blockWeeks != null}
              aria-label="Toggle block"
              className="w-11 h-6 rounded-full relative shrink-0"
              style={{ background: blockWeeks != null ? "var(--neon)" : "var(--color-neutral-800)" }}
            >
              <span
                className="absolute top-0.5 w-5 h-5 rounded-full transition-all"
                style={{ background: "#0a0a0a", left: blockWeeks != null ? "22px" : "2px" }}
              />
            </button>
          </div>
        </div>
      )}

      <div className="flex gap-1.5 flex-wrap">
        {(dayDragOrder ?? days.map((_, i) => i)).map((i) => {
          const d = days[i];
          const isActive = i === activeDayIndex;
          const isDraggingDay = i === draggingDayIndex;
          return (
            <div
              key={i}
              ref={(el) => {
                if (el) dayTabRefs.current.set(i, el);
                else dayTabRefs.current.delete(i);
              }}
              // Dragging starts from a pointerdown ANYWHERE on this tab (see
              // onPointerDown below), not a dedicated grip — a grip sized to
              // match its own icon (originally 16x20px, then widened to
              // 32x32px) was still unreliable to land a touch on in real
              // testing. A tap-vs-drag deadzone (handleDayDragPointerDown's
              // `armed` check) is what keeps a plain tap on the label button
              // working normally instead of every tap starting a "drag".
              onPointerDown={(e) => days.length > 1 && handleDayDragPointerDown(i, e)}
              className={`flex items-center ${days.length > 1 ? "pl-1.5 pr-3.5" : "px-3.5"} py-1.5 rounded-full text-sm font-semibold`}
              style={{
                background: isActive ? "var(--neon)" : "var(--color-surface)",
                color: isActive ? "#0a0a0a" : "var(--color-text)",
                // Must say "fixed" here, matching what handleDayDragPointerDown's
                // arm() sets imperatively — every setDayDragOrder update
                // during the drag re-renders this, and React re-applies
                // whatever this style OBJECT says for any property it
                // declares (unlike `transform`/`left`/`top`/`width` below,
                // which are only ever set imperatively and never appear
                // here, so React leaves them alone). Saying "relative" here
                // while the drag handler set "fixed" meant every mid-drag
                // re-render silently reverted it back to "relative",
                // reintroducing the flow-jump this fixed-position approach
                // exists to avoid.
                position: isDraggingDay ? "fixed" : undefined,
                zIndex: isDraggingDay ? 10 : undefined,
                boxShadow: isDraggingDay ? "var(--shadow-md)" : undefined,
                transition: isDraggingDay ? "none" : "transform 0.15s ease",
                touchAction: days.length > 1 ? "none" : undefined,
              }}
            >
              {days.length > 1 && (
                <span
                  aria-hidden
                  className="shrink-0 -ml-0.5 mr-0.5 flex items-center justify-center w-4 h-5"
                  style={{ color: isActive ? "rgba(10,10,10,.5)" : "var(--color-neutral-600)" }}
                >
                  <DotsSixVertical size={13} weight="bold" />
                </span>
              )}
              <button onClick={() => setActiveDayIndex(i)} className="whitespace-nowrap">
                {d.label}
              </button>
            </div>
          );
        })}
        <button onClick={addDay} className="px-3.5 py-1.5 rounded-full text-sm" style={{ border: "1px dashed var(--color-neutral-700)", color: "var(--color-neutral-400)" }}>
          + Add day
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {activeDay && activeDay.exercises.length > 0 && (() => {
          // `.some()`, not `.every()` — this button reflects "is there any
          // warmup to clear", so manually removing one exercise's single
          // warmup set doesn't flip the whole control back to "+ Add" while
          // other exercises in the day still have theirs.
          const anyHaveWarmup = activeDay.exercises.some((ex) => ex.sets[0]?.isWarmup);
          return (
            <button
              onClick={() => (anyHaveWarmup ? removeWarmupFromAllInDay(activeDayIndex) : addWarmupToAllInDay(activeDayIndex))}
              className="self-start text-xs font-semibold px-3.5 py-1.5 rounded-full"
              style={
                anyHaveWarmup
                  ? { background: "var(--neon)", color: "#0a0a0a" }
                  : { background: "var(--color-surface)", color: "var(--color-text)" }
              }
            >
              {anyHaveWarmup ? "Remove warmup sets" : "+ Add warmup to all (this day)"}
            </button>
          );
        })()}

        {/* "to all" counterpart to the per-day "+ Add activity" button below
            — picks one activity (e.g. a cardio finisher) and adds it to
            every day at once, instead of re-adding it day by day. Only
            useful with more than one day. */}
        {days.length > 1 && (
          <button
            onClick={() => setAddingActivityForAllDays((v) => !v)}
            className="self-start text-xs font-semibold px-3.5 py-1.5 rounded-full"
            style={{ background: "var(--color-surface)", color: "var(--color-text)" }}
          >
            + Add activity to all days
          </button>
        )}

        {/* Same "to all" idea as the warmup button above, for rest time —
            one pick instead of opening "Set rest time" per exercise. */}
        {activeDay && activeDay.exercises.length > 1 && (
          <button
            onClick={() => setEditingRestForAllInDay(true)}
            className="self-start text-xs font-semibold px-3.5 py-1.5 rounded-full"
            style={{ background: "var(--color-surface)", color: "var(--color-text)" }}
          >
            + Set rest time for all (this day)
          </button>
        )}
      </div>

      {addingActivityForAllDays && <ActivityPickerForDay onAdd={addActivityToAllDays} onCancel={() => setAddingActivityForAllDays(false)} />}

      {activeDay && (
        <div className="rounded-[20px] p-3.5 flex flex-col gap-3" style={{ background: "var(--color-surface)" }}>
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <input
                value={activeDay.label}
                onChange={(e) => updateDayLabel(activeDayIndex, e.target.value)}
                onKeyDown={(e) => {
                  if (isAtCharLimit(activeDay.label.length, NAME_MAX_LENGTH, e)) setDayLabelWarningIndex(activeDayIndex);
                }}
                maxLength={NAME_MAX_LENGTH}
                className="w-full h-10 px-3 rounded-xl text-sm outline-none"
                style={{ background: "var(--color-neutral-900)", color: "var(--color-text)" }}
              />
              {dayLabelWarningIndex === activeDayIndex && (
                <InlineFieldWarning message={`${NAME_MAX_LENGTH} character limit`} onDone={() => setDayLabelWarningIndex(null)} />
              )}
            </div>
            {days.length > 1 && (
              <button onClick={() => removeDay(activeDayIndex)} className="text-xs" style={{ color: "var(--danger)" }}>
                Remove day
              </button>
            )}
          </div>

          <div className="flex flex-col gap-2">
            {(exDragOrder ?? activeDay.exercises.map((_, i) => i)).map((exIndex) => {
              const ex = activeDay.exercises[exIndex];
              const isDraggingEx = draggingExIndex === exIndex;
              const isCollapsed = !expandedEx.has(`${activeDayIndex}-${exIndex}`);
              return (
              <div
                key={exIndex}
                ref={(el) => {
                  if (el) exRowRefs.current.set(exIndex, el);
                  else exRowRefs.current.delete(exIndex);
                }}
                className="rounded-2xl p-2.5"
                style={{
                  background: "var(--color-neutral-900)",
                  // `transform` deliberately never set via React here — the
                  // drag handler mutates it directly on the DOM node many
                  // times a second via rAF; see ActiveSession's identical
                  // comment for why letting React manage it too would stomp
                  // the live value on any incidental re-render mid-drag.
                  position: isDraggingEx ? "relative" : undefined,
                  zIndex: isDraggingEx ? 10 : undefined,
                  boxShadow: isDraggingEx ? "var(--shadow-md)" : undefined,
                  transition: isDraggingEx ? "none" : "transform 0.15s ease",
                }}
              >
                <div className="flex items-center justify-between mb-1.5 gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {activeDay.exercises.length > 1 && (
                      <span
                        onPointerDown={(e) => handleExDragPointerDown(exIndex, e)}
                        aria-label="Drag to reorder"
                        className="shrink-0 -ml-1 flex items-center justify-center w-6 h-14"
                        style={{ color: "var(--color-neutral-600)", touchAction: "none" }}
                      >
                        <DotsSixVertical size={16} weight="bold" />
                      </span>
                    )}
                    {/* A plain div, not a button — it still toggles collapse
                        on click same as before, but the rest-time chip
                        below needs to be its OWN tappable button (click to
                        edit, instead of only through the ⋯ menu), and a
                        button can't nest inside another button. */}
                    <div
                      onClick={() => toggleExCollapsed(activeDayIndex, exIndex)}
                      role="button"
                      tabIndex={0}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                    >
                      <span className="w-14 h-14 rounded-lg shrink-0 overflow-hidden" style={{ background: "var(--color-surface)" }}>
                        <EntityImage name={ex.exercise.name} imageUrl={ex.exercise.imageUrl} thumbPath={ex.exercise.thumbPath} demoImageUrl={ex.exercise.demoImageUrl} />
                      </span>
                      <span className="flex flex-col min-w-0">
                        <span className="text-sm font-medium truncate">{ex.exercise.name}</span>
                        <span className="flex items-center gap-1 text-xs" style={{ color: "var(--color-neutral-500)" }}>
                          {isCollapsed && (
                            <span>
                              {ex.sets.length} set{ex.sets.length === 1 ? "" : "s"} ·{" "}
                            </span>
                          )}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingRestFor({ dayIndex: activeDayIndex, exIndex });
                            }}
                            className="underline-offset-2"
                            style={{ textDecoration: "underline", textDecorationColor: "var(--color-neutral-700)" }}
                          >
                            {restDefaults[ex.exercise.id] != null ? `Rest ${restDefaults[ex.exercise.id]}s` : "Set rest time"}
                          </button>
                        </span>
                      </span>
                      <CaretDown
                        size={13}
                        className="shrink-0"
                        style={{ color: "var(--color-neutral-600)", transform: isCollapsed ? "rotate(-90deg)" : undefined, transition: "transform .2s" }}
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <DropdownMenu
                      items={[
                        {
                          label: "Replace exercise",
                          icon: <ArrowsClockwise size={16} />,
                          onSelect: () => setReplacingExercise({ dayIndex: activeDayIndex, exIndex }),
                        },
                        {
                          label: "View in library",
                          icon: <MagnifyingGlass size={16} />,
                          onSelect: () => {
                            // Reuses the "Add exercises" round-trip draft so
                            // this return lands back on the same day instead
                            // of resetting to Day 1 — see activeDayIndex's
                            // own init above.
                            saveDraft(addingExerciseDraftKey, { dayIndex: activeDayIndex });
                            saveReturnScroll();
                            // Coaching flow: the client's own history/chart,
                            // not the admin's — see ExerciseDetail's forUserId
                            // handling.
                            navigate(
                              forUserId ? `/exercise/${ex.exercise.id}?forUserId=${forUserId}` : `/exercise/${ex.exercise.id}`,
                              forUserId ? { state: { forUserName } } : undefined
                            );
                          },
                        },
                        ...(days.length > 1
                          ? [
                              {
                                label: "Move to another day",
                                icon: <CalendarBlank size={16} />,
                                onSelect: () => setMovingExercise({ dayIndex: activeDayIndex, exIndex }),
                              },
                            ]
                          : []),
                        {
                          label: "Remove exercise",
                          icon: <Trash size={16} />,
                          danger: true,
                          onSelect: () => removeExercise(activeDayIndex, exIndex),
                        },
                      ]}
                    />
                  </div>
                </div>
                {replacingExercise?.dayIndex === activeDayIndex && replacingExercise.exIndex === exIndex && (
                  <div className="mb-2">
                    <ExercisePicker
                      single
                      onAdd={([newExercise]) => replaceExercise(activeDayIndex, exIndex, newExercise)}
                      onCancel={() => setReplacingExercise(null)}
                    />
                  </div>
                )}
                {!isCollapsed && (
                  <>
                    <div className="relative">
                      <textarea
                        placeholder="Notes (e.g. pause 1s at bottom)"
                        value={ex.notes}
                        onChange={(e) => updateExerciseNotes(activeDayIndex, exIndex, e.target.value)}
                        onKeyDown={(e) => {
                          if (isAtCharLimit(ex.notes.length, NOTES_MAX_LENGTH, e)) setNotesWarningKey(`${activeDayIndex}-${exIndex}`);
                        }}
                        onInput={(e) => resizeTextarea(e.currentTarget)}
                        ref={resizeTextarea}
                        rows={1}
                        maxLength={NOTES_MAX_LENGTH}
                        className="gt-plain-textarea w-full mb-1.5 px-3 py-2.5 rounded-xl text-[13px] outline-none resize-none overflow-hidden"
                        style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)", color: "var(--color-neutral-400)" }}
                      />
                      {notesWarningKey === `${activeDayIndex}-${exIndex}` && (
                        <InlineFieldWarning message={`${NOTES_MAX_LENGTH} character limit`} onDone={() => setNotesWarningKey(null)} />
                      )}
                    </div>
                    <div className="flex flex-col gap-1">
                      {forUserId && lastWeekSummary && (
                        <div className="text-[11px] pl-1 -mb-0.5" style={{ color: "var(--color-neutral-500)" }}>
                          Week {lastWeekSummary.weekNumber}: green = hit target, red = missed — shown under each set below
                        </div>
                      )}
                      {forUserId &&
                        lastWeekSummary &&
                        (() => {
                          const clientNote = getLastWeekNote(lastWeekSummary, activeDayIndex + 1, ex.exercise.id);
                          if (!clientNote) return null;
                          return (
                            <div
                              className="text-[12px] px-2.5 py-2 rounded-lg -mb-0.5"
                              style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-300)" }}
                            >
                              <span className="font-semibold" style={{ color: "var(--color-accent)" }}>
                                {forUserName ?? "Client"}'s note from last week:
                              </span>{" "}
                              {clientNote}
                            </div>
                          );
                        })()}
                      {(() => {
                        const renderOrder = setDragOrder?.exIndex === exIndex ? setDragOrder.order : ex.sets.map((_, i) => i);
                        return renderOrder.map((setIndex, visualPosition) => {
                        const s = ex.sets[setIndex];
                        const isDraggingThisSet = draggingSet?.exIndex === exIndex && draggingSet.setIndex === setIndex;
                        const e1rm = clientRepMaxes.get(ex.exercise.id);
                        const rpe = e1rm != null && s.fixedWeight ? estimateRPE(Number(s.fixedWeight), s.targetReps, e1rm) : null;
                        // 1-based position among non-warmup sets only — warmups never
                        // occupy "set 1" regardless of how many precede this one. Based
                        // on this set's CURRENT VISUAL position (renderOrder), not its
                        // raw array index, so the Target/Logged comparison below always
                        // follows the set as it's dragged to a new spot instead of
                        // staying pinned to whichever set now sits at the old index.
                        const workingNumber = renderOrder.slice(0, visualPosition + 1).filter((idx) => !ex.sets[idx].isWarmup).length;
                        // Lines up this set's row against the SAME working-set position
                        // from the client's last closed week for this exercise, so a
                        // coach can see what actually happened directly under the field
                        // they're about to change — warmups have no target to compare
                        // against, so skip those.
                        const lastWeekSet = !s.isWarmup ? getLastWeekSet(lastWeekSummary, activeDayIndex + 1, ex.exercise.id, workingNumber - 1) : null;
                        return (
                          <div
                            key={setIndex}
                            ref={(el) => {
                              const key = `${exIndex}-${setIndex}`;
                              if (el) setRowRefs.current.set(key, el);
                              else setRowRefs.current.delete(key);
                            }}
                            style={{
                              // Deliberately never set via React once dragging — see
                              // handleSetDragPointerDown, same rAF-direct-DOM-transform
                              // reasoning as the exercise-level drag above.
                              position: isDraggingThisSet ? "relative" : undefined,
                              zIndex: isDraggingThisSet ? 10 : undefined,
                              transition: isDraggingThisSet ? "none" : "transform 0.15s ease",
                            }}
                          >
                            <RoutineSetRow
                              displayNumber={workingNumber}
                              set={s}
                              weightUnit={weightUnit}
                              equipment={ex.exercise.equipment}
                              deletable={ex.sets.length > 1}
                              onChange={(patch) => updateSet(activeDayIndex, exIndex, setIndex, patch)}
                              onDelete={() => removeSetFromExercise(activeDayIndex, exIndex, setIndex)}
                              onDragPointerDown={(e) => handleSetDragPointerDown(exIndex, setIndex, e)}
                              rpe={rpe}
                              isTimed={ex.exercise.isTimed}
                              highlight={lastWeekSet ? (lastWeekSet.loggedReps != null ? (lastWeekSet.met ? "met" : "missed") : undefined) : undefined}
                            />
                            {lastWeekSet?.targetReps != null && (
                              <div className="flex flex-col gap-1 pl-[46px] pr-1.5 -mt-1 mb-1">
                                <LastWeekStatRow
                                  label="Target"
                                  weightKg={lastWeekSet.targetWeightKg}
                                  reps={lastWeekSet.targetReps}
                                  isTimed={ex.exercise.isTimed}
                                  weightUnit={weightUnit}
                                />
                                {lastWeekSet.loggedReps != null && (
                                  <LastWeekStatRow
                                    label="Logged"
                                    weightKg={lastWeekSet.loggedWeightKg}
                                    reps={lastWeekSet.loggedReps}
                                    isTimed={ex.exercise.isTimed}
                                    weightUnit={weightUnit}
                                    tint={lastWeekSet.met ? "met" : "missed"}
                                  />
                                )}
                              </div>
                            )}
                          </div>
                        );
                        });
                      })()}
                    </div>
                    <button
                      onClick={() => addSetToExercise(activeDayIndex, exIndex)}
                      className="w-full h-[42px] mt-1.5 rounded-full text-sm flex items-center justify-center gap-1.5"
                      style={{ border: "1px dashed var(--color-neutral-700)", color: "var(--color-neutral-300)" }}
                    >
                      <Plus size={14} /> Add set
                    </button>
                  </>
                )}
              </div>
              );
              })}
          </div>

          <button
            onClick={() => {
              saveDraft(addingExerciseDraftKey, { dayIndex: activeDayIndex });
              navigate("/workout/library/pick", {
                // Include the query string too, not just the bare path — this
                // page's own ?forUserId=... (the admin "build a client's
                // split" flow, see CreateRoutine's top-level comment) was
                // getting silently dropped on the round trip through the
                // picker otherwise, so the eventual save fell back to
                // creating the routine under the ADMIN's own account instead
                // of the client's.
                state: { returnTo: location.pathname + location.search, excludeIds: activeDay.exercises.map((ex) => ex.exercise.id) },
              });
            }}
            className="w-full h-11 rounded-full text-sm flex items-center justify-center gap-1.5"
            style={{ border: "1px dashed var(--color-neutral-700)", color: "var(--color-neutral-400)" }}
          >
            <Plus size={14} /> Add exercises
          </button>

          {activeDay.activities.length > 0 && (
            <div className="flex flex-col gap-1.5">
              {activeDay.activities.map((a, aIndex) => {
                const Icon = getActivityIcon(a.activity);
                return (
                  <div key={a.activity.id} className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl" style={{ background: "var(--color-neutral-900)" }}>
                    <Icon size={16} style={{ color: "var(--color-accent)" }} />
                    <span className="flex-1 text-sm font-medium">{a.activity.name}</span>
                    <button
                      onClick={() => setEditingActivityTimeFor({ dayIndex: activeDayIndex, aIndex })}
                      className="h-8 px-3 rounded-lg text-xs font-semibold shrink-0"
                      style={{ background: "var(--color-neutral-800)", color: a.targetDurationSec ? "var(--color-text)" : "var(--color-neutral-500)" }}
                    >
                      {a.targetDurationSec ? `${Math.round(a.targetDurationSec / 60)} min` : "Set time"}
                    </button>
                    <button onClick={() => removeActivityFromDay(activeDayIndex, aIndex)} className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
                      ×
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {addingActivity ? (
            <ActivityPickerForDay onAdd={addActivityToDay} onCancel={() => setAddingActivity(false)} />
          ) : (
            <button
              onClick={() => setAddingActivity(true)}
              className="w-full h-11 rounded-full text-sm flex items-center justify-center gap-1.5"
              style={{ border: "1px dashed var(--color-neutral-700)", color: "var(--color-neutral-400)" }}
            >
              <Plus size={14} /> Add activity
            </button>
          )}
        </div>
      )}

      {importOpen && forUserId && (
        <ImportSplitSheet forUserName={forUserName} forUserId={forUserId} onPick={handleImportPick} onClose={() => setImportOpen(false)} />
      )}

      {movingExercise &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-end animate-gt-fade" style={{ background: "rgba(0,0,0,.6)" }} onClick={() => setMovingExercise(null)}>
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg mx-auto flex flex-col gap-1 p-2 pb-4 animate-gt-sheet"
              style={{ background: "var(--color-surface)", borderRadius: "24px 24px 0 0" }}
            >
              <div className="w-9 h-1 rounded-full mx-auto mt-1 mb-2" style={{ background: "var(--color-neutral-700)" }} />
              <div className="text-sm font-semibold text-center pb-2">Move to which day?</div>
              {days.map((d, i) =>
                i === movingExercise.dayIndex ? null : (
                  <button
                    key={i}
                    onClick={() => moveExerciseToDay(movingExercise.dayIndex, movingExercise.exIndex, i)}
                    className="flex items-center gap-2.5 text-left px-3.5 py-3 rounded-2xl text-[15px]"
                  >
                    {d.label || `Day ${i + 1}`}
                  </button>
                )
              )}
            </div>
          </div>,
          document.body
        )}

      {editingRestFor &&
        (() => {
          const exercise = days[editingRestFor.dayIndex]?.exercises[editingRestFor.exIndex]?.exercise;
          if (!exercise) return null;
          return (
            // Same mm:ss roulette the live workout's rest timer and Workout
            // Settings already use — this was the one place in the app still
            // showing a raw seconds count ("95 sec") instead of "1:35" once
            // past a minute.
            <RestDurationPicker
              title={`Rest time — ${exercise.name}`}
              // Was hardcoded to 90 regardless of what's already set — opening
              // the picker to edit an existing rest time silently reset it
              // back to 90 unless you remembered to re-enter the real value.
              initialSeconds={restDefaults[exercise.id] ?? 90}
              onDone={(v) => handleSaveRest(exercise.id, v)}
              onCancel={() => setEditingRestFor(null)}
            />
          );
        })()}

      {editingRestForAllInDay && (
        <RestDurationPicker
          title={`Rest time — all of ${activeDay.label || "this day"}`}
          initialSeconds={90}
          onDone={handleSaveRestForAllInDay}
          onCancel={() => setEditingRestForAllInDay(false)}
        />
      )}

      {editingActivityTimeFor &&
        (() => {
          const activity = days[editingActivityTimeFor.dayIndex]?.activities[editingActivityTimeFor.aIndex];
          if (!activity) return null;
          return (
            <NumberWheelPicker
              title={`Target time — ${activity.activity.name}`}
              unitLabel="min"
              min={0}
              max={120}
              step={1}
              major={5}
              initialValue={activity.targetDurationSec ? Math.round(activity.targetDurationSec / 60) : 10}
              thresholdId="activity-target-time"
              onDone={(v) => {
                updateActivityTargetTime(editingActivityTimeFor.dayIndex, editingActivityTimeFor.aIndex, v > 0 ? v * 60 : null);
                setEditingActivityTimeFor(null);
              }}
              onCancel={() => setEditingActivityTimeFor(null)}
            />
          );
        })()}

      {createPortal(
        <div className="fixed left-4 right-4 bottom-4 z-30 max-w-lg mx-auto">
          <button onClick={handleSave} disabled={saving} className="btn-primary w-full h-[52px] text-[15px] shadow-lg">
            {saving ? "Saving…" : "Save split"}
          </button>
        </div>,
        document.body
      )}
      {dialog}
    </div>
  );
}

// Bottom-sheet source/list picker for "Import an existing split" (admin
// coaching flow only). Picking a source fetches that source's custom splits;
// picking a split just hands the full ProgramDetail back to the caller,
// which copies it into the builder — nothing is assigned here directly.
function ImportSplitSheet({
  forUserId,
  forUserName,
  onPick,
  onClose,
}: {
  forUserId: string;
  forUserName: string | null;
  onPick: (program: ProgramDetail) => void;
  onClose: () => void;
}) {
  const { weightUnit } = useUserUnits();
  const [source, setSource] = useState<"mine" | "theirs" | null>(null);
  const [list, setList] = useState<Array<{ id: string; name: string; description: string | null; createdAt: string }> | null>(null);
  const [loadingProgram, setLoadingProgram] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  // Tapping a split now previews its days/exercises first, rather than
  // importing it blind — "Use this split" is a separate, deliberate step.
  const [preview, setPreview] = useState<ProgramDetail | null>(null);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  useEffect(() => {
    if (!source) return;
    setList(null);
    setListError(null);
    const fetchList = source === "mine" ? getPrograms().then((ps) => ps.filter((p) => p.type === "custom")) : getAdminUserPrograms(forUserId);
    fetchList.then(setList).catch((e) => setListError((e as Error).message));
  }, [source, forUserId]);

  async function previewProgram(id: string) {
    setLoadingProgram(true);
    try {
      const program = await getProgram(id);
      setPreview(program);
    } catch (e) {
      setListError((e as Error).message);
    } finally {
      setLoadingProgram(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end animate-gt-fade" style={{ background: "rgba(0,0,0,.6)" }} onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg mx-auto flex flex-col gap-3 pb-4 px-4 animate-gt-sheet max-h-[85vh] overflow-y-auto"
        style={{ background: "var(--color-surface)", borderRadius: "24px 24px 0 0" }}
      >
        <div className="w-9 h-1 rounded-full mx-auto mt-3 mb-1" style={{ background: "var(--color-neutral-700)" }} />
        <div className="flex items-center justify-between">
          <span className="text-base font-semibold">{preview ? preview.name : source ? "Choose a split" : "Import from"}</span>
          <button onClick={onClose} aria-label="Close" className="w-7 h-7 rounded-full flex items-center justify-center" style={{ color: "var(--color-neutral-400)" }}>
            <X size={14} weight="bold" />
          </button>
        </div>

        {preview && (
          <div className="flex flex-col gap-3 pb-1">
            <button onClick={() => setPreview(null)} className="text-xs self-start" style={{ color: "var(--color-neutral-500)" }}>
              ← Back
            </button>
            {preview.description && (
              <span className="text-sm" style={{ color: "var(--color-neutral-400)" }}>
                {preview.description}
              </span>
            )}
            <div className="flex flex-col gap-3">
              {(preview.weeks[0]?.days ?? []).map((day) => (
                <div key={day.id} className="rounded-2xl p-3.5 flex flex-col gap-2.5" style={{ background: "var(--color-neutral-900)" }}>
                  <span className="text-sm font-semibold" style={{ color: "var(--color-neutral-300)" }}>
                    {day.label || `Day ${day.dayNumber}`}
                  </span>
                  <div className="flex flex-col gap-2">
                    {(day.exerciseSlots ?? []).map((slot) => (
                      <div key={slot.id} className="flex items-center gap-2.5">
                        <span className="w-9 h-9 shrink-0 rounded-full overflow-hidden">
                          <EntityImage name={slot.exercise?.name ?? "Exercise"} imageUrl={slot.exercise?.imageUrl} thumbPath={slot.exercise?.thumbPath} demoImageUrl={slot.exercise?.demoImageUrl} />
                        </span>
                        <div className="flex-1 min-w-0">
                          <div className="text-sm truncate">{slot.exercise?.name ?? "Exercise"}</div>
                          <div className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                            {slot.sets.length} set{slot.sets.length === 1 ? "" : "s"}
                            {slot.sets[0]?.targetReps != null ? ` · ${slot.sets[0].targetReps} reps` : ""}
                            {slot.sets[0]?.fixedWeight != null ? ` · ${toDisplayWeight(slot.sets[0].fixedWeight, weightUnit)}${weightUnit}` : ""}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <button onClick={() => onPick(preview)} className="btn-primary w-full h-11 text-sm mt-1">
              Use this split
            </button>
          </div>
        )}

        {!preview && !source && (
          <div className="flex flex-col gap-2 pb-1">
            <button onClick={() => setSource("mine")} className="w-full h-12 rounded-xl text-sm font-semibold text-left px-4" style={{ background: "var(--color-neutral-900)" }}>
              One of my splits
            </button>
            <button onClick={() => setSource("theirs")} className="w-full h-12 rounded-xl text-sm font-semibold text-left px-4" style={{ background: "var(--color-neutral-900)" }}>
              One of {forUserName ?? "their"}'s splits
            </button>
          </div>
        )}

        {!preview && source && (
          <div className="flex flex-col gap-2 pb-1">
            <button onClick={() => setSource(null)} className="text-xs self-start mb-1" style={{ color: "var(--color-neutral-500)" }}>
              ← Back
            </button>
            {listError && (
              <p className="text-sm" style={{ color: "var(--danger)" }}>
                {listError}
              </p>
            )}
            {!list && !listError && (
              <p className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
                Loading…
              </p>
            )}
            {list && list.length === 0 && (
              <p className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
                {source === "mine" ? "You have no splits yet." : `${forUserName ?? "This client"} has no splits yet.`}
              </p>
            )}
            {list?.map((p) => (
              <button
                key={p.id}
                onClick={() => previewProgram(p.id)}
                disabled={loadingProgram}
                className="w-full rounded-xl text-left px-4 py-3 flex flex-col gap-0.5"
                style={{ background: "var(--color-neutral-900)" }}
              >
                <span className="text-sm font-semibold">{p.name}</span>
                {p.description && (
                  <span className="text-xs truncate" style={{ color: "var(--color-neutral-500)" }}>
                    {p.description}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
