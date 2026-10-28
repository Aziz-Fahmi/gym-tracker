import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { Minus, Plus, ArrowsClockwise, MagnifyingGlass, Trash, DotsSixVertical, CaretDown, Info } from "@phosphor-icons/react";
import type { Exercise } from "@gym-tracker/shared";
import { ActivityDto, createCustomProgram, getActivities, getProgram, updateCustomProgram } from "../api";
import { BackButton } from "../components/BackButton";
import { useConfirm } from "../components/ConfirmDialog";
import { ExercisePicker } from "../components/ExercisePicker";
import { EntityImage } from "../components/EntityImage";
import { DropdownMenu } from "../components/DropdownMenu";
import { SwipeToDelete } from "../components/SwipeToDelete";
import { getActivityIcon } from "../lib/activityIcons";
import { saveReturnScroll, consumeReturnScroll } from "../lib/returnScroll";
import { saveDraft, loadDraft, clearDraft } from "../lib/pageDraft";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";
import { ClearButton } from "../components/ClearButton";
import { toDisplayWeight, toStoredWeight, useUserUnits, WeightUnit } from "../lib/units";
import { sortWarmupFirst } from "../lib/sets";
import { NumberWheelPicker } from "../components/NumberWheelPicker";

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

function blankDraftSet(): DraftSet {
  return { targetReps: 8, fixedWeight: "", isWarmup: false, isDropset: false, isAmrap: false };
}

function defaultDraftSets(): DraftSet[] {
  return [blankDraftSet(), blankDraftSet(), blankDraftSet()];
}

// A planned cardio/activity slot for the day (e.g. "Cycling, 20 min") — tracked
// by time rather than sets/reps, so it lives alongside `exercises` but never
// mixes into the set-based structure above.
interface DraftActivity {
  activity: ActivityDto;
}

interface DraftDay {
  label: string;
  exercises: DraftExercise[];
  activities: DraftActivity[];
}

// Minimal picker for adding one activity (with an optional target time) to a
// routine day — deliberately simpler than ExercisePicker's multi-select
// library browser since a routine only ever needs a handful of cardio slots,
// each with its own target time entered right where it's picked.
function ActivityPickerForDay({ onAdd, onCancel }: { onAdd: (activity: ActivityDto) => void; onCancel: () => void }) {
  const [activities, setActivities] = useState<ActivityDto[]>([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<ActivityDto | null>(null);
  const [error, setError] = useState<string | null>(null);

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
              <Icon size={16} />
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
      <div className="flex gap-2">
        <button onClick={onCancel} className="flex-1 h-10 rounded-full text-sm" style={{ border: "1px solid var(--color-divider)" }}>
          Cancel
        </button>
        <button onClick={() => selected && onAdd(selected)} disabled={!selected} className="btn-primary flex-1 h-10 text-sm">
          Add activity
        </button>
      </div>
    </div>
  );
}

// Mirrors the live-workout SetRow's stepper layout (components/SetRow.tsx)
// — numbered slot, weight/reps steppers in neutral-900 pills — instead of
// plain number inputs, so planning a routine feels like the screen it's
// planning for. The index slot also doubles as a tap-to-cycle set-type
// control (Normal → Warmup → Dropset → AMRAP), same as the live SetRow, so a
// routine template can specify which sets are warmups/dropsets ahead of time.
function RoutineSetRow({
  index,
  set,
  weightUnit,
  equipment,
  onChange,
  onDelete,
  deletable,
}: {
  index: number;
  set: DraftSet;
  weightUnit: WeightUnit;
  equipment?: string | null;
  onChange: (patch: Partial<DraftSet>) => void;
  onDelete: () => void;
  deletable: boolean;
}) {
  const repsStep = 1;
  const isDumbbell = equipment?.toLowerCase() === "dumbbell";
  const weightStep = weightUnit === "kg" ? (isDumbbell ? 1 : 1.25) : 5;
  // Same reasoning as SetRow.tsx's repsMax — resistance-loaded equipment
  // tops out well under 50 reps a set, bodyweight/band/other can run higher.
  const LOW_MAX_REPS_EQUIPMENT = new Set(["dumbbell", "barbell", "machine", "cable", "kettlebell"]);
  const repsMax = LOW_MAX_REPS_EQUIPMENT.has(equipment?.toLowerCase() ?? "") ? 30 : 100;
  const displayWeight = set.fixedWeight ? toDisplayWeight(Number(set.fixedWeight), weightUnit) : null;
  const [wheelField, setWheelField] = useState<"weight" | "reps" | null>(null);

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

  function cycleType() {
    if (set.isAmrap) onChange({ isWarmup: false, isDropset: false, isAmrap: false });
    else if (set.isDropset) onChange({ isWarmup: false, isDropset: false, isAmrap: true });
    else if (set.isWarmup) onChange({ isWarmup: false, isDropset: true, isAmrap: false });
    else onChange({ isWarmup: true, isDropset: false, isAmrap: false });
  }

  return (
    <>
      <SwipeToDelete onDelete={() => deletable && onDelete()}>
        <div className="grid items-center gap-1.5 p-1.5" style={{ gridTemplateColumns: "28px minmax(0,1fr) minmax(0,1fr)" }}>
          <button
            onClick={cycleType}
            className="flex flex-col items-center justify-center gap-0.5"
            aria-label="Cycle set type (normal / warmup / dropset / AMRAP)"
            title="Tap to cycle set type"
          >
            <span
              className="text-[15px] font-bold text-center"
              style={{ color: set.isWarmup ? "var(--color-accent)" : set.isDropset ? "var(--danger)" : "var(--color-neutral-400)" }}
            >
              {set.isWarmup ? "W" : set.isDropset ? "D" : index + 1}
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
                {set.targetReps}
              </span>
              <span className="text-[9px] tracking-[0.08em] uppercase" style={{ color: "var(--color-neutral-600)" }}>
                reps
              </span>
            </button>
            <button onClick={() => onChange({ targetReps: set.targetReps + repsStep })} aria-label="More reps" className="w-7 h-full flex items-center justify-center" style={{ color: "var(--color-neutral-400)" }}>
              <Plus size={13} />
            </button>
          </div>

        </div>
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
          tickGap={4}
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
          title="Target reps"
          min={0}
          max={repsMax}
          thresholdId={LOW_MAX_REPS_EQUIPMENT.has(equipment?.toLowerCase() ?? "") ? "reps-low" : "reps-high"}
          step={1}
          major={5}
          initialValue={set.targetReps}
          onDone={(v) => {
            onChange({ targetReps: v });
            setWheelField(null);
          }}
          onCancel={() => setWheelField(null)}
        />
      )}
    </>
  );
}

export default function CreateRoutine() {
  const navigate = useNavigate();
  const hasFloatingBar = useActiveWorkoutBar();
  const location = useLocation();
  const { confirm, dialog } = useConfirm();
  const { weightUnit } = useUserUnits();
  const { id: editId } = useParams<{ id: string }>();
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
      ? loadDraft<{ name: string; description: string; days: DraftDay[] }>(routineDraftKey)
      : null;
  const [name, setName] = useState(restoredRoutine?.name ?? "");
  const [description, setDescription] = useState(restoredRoutine?.description ?? "");
  const [days, setDays] = useState<DraftDay[]>(restoredRoutine?.days ?? [{ label: "Day 1", exercises: [], activities: [] }]);
  const [activeDayIndex, setActiveDayIndex] = useState(restoredAddingExercise?.dayIndex ?? 0);
  const [replacingExercise, setReplacingExercise] = useState<{ dayIndex: number; exIndex: number } | null>(null);
  const [addingActivity, setAddingActivity] = useState(false);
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
    navigate(location.pathname, { replace: true, state: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state]);

  // Survives a hard refresh (new-routine flow) or the exercise-picker round
  // trip (edit flow, gated at restore time above) — see restoredRoutine.
  useEffect(() => {
    saveDraft(routineDraftKey, { name, description, days });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routineDraftKey, name, description, days]);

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
        setName(program.name);
        setDescription(program.description ?? "");
        const week = program.weeks[0];
        const loadedDays: DraftDay[] = (week?.days ?? []).map((d) => ({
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
                  : defaultDraftSets(),
            })),
          activities: (d.activities ?? []).map((a) => ({
            activity: a.activity,
          })),
        }));
        if (loadedDays.length > 0) setDays(loadedDays);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setLoading(false);
      }
    })();
  }, [editId]);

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
          .map((exercise) => ({ exercise, sets: defaultDraftSets(), notes: "" }));
        return { ...d, exercises: [...d.exercises, ...additions] };
      })
    );
  }

  function addActivityToDay(activity: ActivityDto) {
    setDays((prev) =>
      prev.map((d, i) => {
        if (i !== activeDayIndex) return d;
        if (d.activities.some((a) => a.activity.id === activity.id)) return d;
        return { ...d, activities: [...d.activities, { activity }] };
      })
    );
    setAddingActivity(false);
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
                const newSet = last ? { ...last } : blankDraftSet();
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
          })),
        })),
      };
      if (editId) {
        await updateCustomProgram(editId, payload);
      } else {
        await createCustomProgram(payload);
      }
      clearDraft(routineDraftKey);
      navigate("/workout/routines");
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
            {editId ? "Edit Split" : "New Split"}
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

      <input
        placeholder="Split name (e.g. Upper/Lower Split)"
        value={name}
        onChange={(e) => setName(e.target.value)}
        className="w-full h-[46px] px-4 rounded-[14px] text-[15px] outline-none"
        style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)", color: "var(--color-text)" }}
      />
      <textarea
        placeholder="Description (optional)"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        rows={2}
        className="w-full px-4 py-3 rounded-[14px] text-sm outline-none resize-none"
        style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)", color: "var(--color-text)" }}
      />

      <div className="flex gap-1.5 flex-wrap">
        {days.map((d, i) => (
          <button
            key={i}
            onClick={() => setActiveDayIndex(i)}
            className="px-3.5 py-1.5 rounded-full text-sm font-semibold"
            style={{ background: i === activeDayIndex ? "var(--neon)" : "var(--color-surface)", color: i === activeDayIndex ? "#0a0a0a" : "var(--color-text)" }}
          >
            {d.label}
          </button>
        ))}
        <button onClick={addDay} className="px-3.5 py-1.5 rounded-full text-sm" style={{ border: "1px dashed var(--color-neutral-700)", color: "var(--color-neutral-400)" }}>
          + Add day
        </button>
      </div>

      {activeDay && (
        <div className="rounded-[20px] p-3.5 flex flex-col gap-3" style={{ background: "var(--color-surface)" }}>
          <div className="flex items-center gap-2">
            <input
              value={activeDay.label}
              onChange={(e) => updateDayLabel(activeDayIndex, e.target.value)}
              className="flex-1 h-10 px-3 rounded-xl text-sm outline-none"
              style={{ background: "var(--color-neutral-900)", color: "var(--color-text)" }}
            />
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
                    <button
                      onClick={() => toggleExCollapsed(activeDayIndex, exIndex)}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                    >
                      <span className="w-14 h-14 rounded-lg shrink-0 overflow-hidden" style={{ background: "var(--color-surface)" }}>
                        <EntityImage name={ex.exercise.name} imageUrl={ex.exercise.imageUrl} thumbPath={ex.exercise.thumbPath} demoImageUrl={ex.exercise.demoImageUrl} />
                      </span>
                      <span className="flex flex-col min-w-0">
                        <span className="text-sm font-medium truncate">{ex.exercise.name}</span>
                        {isCollapsed && (
                          <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                            {ex.sets.length} set{ex.sets.length === 1 ? "" : "s"}
                          </span>
                        )}
                      </span>
                      <CaretDown
                        size={13}
                        className="shrink-0"
                        style={{ color: "var(--color-neutral-600)", transform: isCollapsed ? "rotate(-90deg)" : undefined, transition: "transform .2s" }}
                      />
                    </button>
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
                            saveReturnScroll();
                            navigate(`/exercise/${ex.exercise.id}`);
                          },
                        },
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
                    <textarea
                      placeholder="Notes (e.g. pause 1s at bottom)"
                      value={ex.notes}
                      onChange={(e) => updateExerciseNotes(activeDayIndex, exIndex, e.target.value)}
                      onInput={(e) => resizeTextarea(e.currentTarget)}
                      ref={resizeTextarea}
                      rows={1}
                      className="gt-plain-textarea w-full mb-1.5 p-0 text-[13px] outline-none resize-none overflow-hidden"
                      style={{ border: "none", background: "transparent", color: "var(--color-neutral-400)" }}
                    />
                    <div className="flex flex-col gap-1">
                      {ex.sets.map((s, setIndex) => (
                        <RoutineSetRow
                          key={setIndex}
                          index={setIndex}
                          set={s}
                          weightUnit={weightUnit}
                          equipment={ex.exercise.equipment}
                          deletable={ex.sets.length > 1}
                          onChange={(patch) => updateSet(activeDayIndex, exIndex, setIndex, patch)}
                          onDelete={() => removeSetFromExercise(activeDayIndex, exIndex, setIndex)}
                        />
                      ))}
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
                state: { returnTo: location.pathname, excludeIds: activeDay.exercises.map((ex) => ex.exercise.id) },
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
