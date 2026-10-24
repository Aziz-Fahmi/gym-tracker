import { memo, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CaretDown, DotsSixVertical, Info, Plus, Sparkle, Trophy } from "@phosphor-icons/react";
import type { Exercise } from "@gym-tracker/shared";
import { getExercises, getRepMaxes, RepMaxRow } from "../api";
import { toDisplayWeight, WeightUnit } from "../lib/units";
import { ExercisePicker } from "./ExercisePicker";
import { EntityImage } from "./EntityImage";
import { SwipeToDelete } from "./SwipeToDelete";
import { EmptyState } from "./FeedSection";

const COLLAPSED_COUNT = 3;
const GRID_COLS = "1fr 46px 46px 46px";
// Order matches how the user asked for them: deadlift, bench, squat, overhead press.
const DEFAULT_NAMES = ["Deadlift", "Bench Press", "Squat", "Overhead Press"];

function formatMax(v: number | null, unit: WeightUnit): string {
  return v == null ? "-" : `${toDisplayWeight(v, unit)}${unit}`;
}

// Profile page's "PR table" — 1RM/3RM/5RM for a user-chosen set of (by
// default compound) lifts, with add/remove/drag-reorder. Selection is
// persisted server-side on the user row (`prTableExerciseIds`), not
// localStorage — it used to live in localStorage, which silently diverged
// per-browser (filled in on phone, invisible on laptop, same account).
export const PRTable = memo(function PRTable({
  unit,
  savedExerciseIds,
  onSave,
}: {
  unit: WeightUnit;
  // null = user has never customized it yet (parent hasn't loaded, or no
  // preference saved) — defaults get applied and written back once.
  savedExerciseIds: string[] | null;
  onSave: (ids: string[]) => void;
}) {
  const navigate = useNavigate();
  const [allExercises, setAllExercises] = useState<Exercise[]>([]);
  const [exerciseIds, setExerciseIds] = useState<string[] | null>(savedExerciseIds);
  const [rows, setRows] = useState<Map<string, RepMaxRow>>(new Map());
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);

  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOrder, setDragOrder] = useState<string[] | null>(null);
  const dragStateRef = useRef<{ id: string } | null>(null);
  const rowRefs = useRef(new Map<string, HTMLElement>());

  useEffect(() => {
    getExercises().then(setAllExercises).catch(() => {});
  }, []);

  // Sync from the parent whenever its own fetch of the user resolves/changes
  // (e.g. after another tab/device's edit) — but local drag/add/remove
  // already calls onSave, so this doesn't fight in-progress edits here.
  useEffect(() => {
    setExerciseIds(savedExerciseIds);
  }, [savedExerciseIds]);

  useEffect(() => {
    if (exerciseIds !== null || allExercises.length === 0) return;
    const defaults = DEFAULT_NAMES.map((n) => allExercises.find((e) => e.name === n)?.id).filter((id): id is string => !!id);
    setExerciseIds(defaults);
    onSave(defaults);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allExercises, exerciseIds]);

  useEffect(() => {
    if (!exerciseIds) return;
    if (exerciseIds.length === 0) {
      setRows(new Map());
      setLoading(false);
      return;
    }
    setLoading(true);
    getRepMaxes(exerciseIds)
      .then((data) => setRows(new Map(data.map((r) => [r.exerciseId, r]))))
      .finally(() => setLoading(false));
  }, [exerciseIds]);

  function exerciseById(id: string): Exercise | undefined {
    return allExercises.find((e) => e.id === id);
  }

  function addExercise(ex: Exercise) {
    setAdding(false);
    setExerciseIds((prev) => {
      const next = prev && !prev.includes(ex.id) ? [...prev, ex.id] : prev ?? [ex.id];
      onSave(next);
      return next;
    });
  }

  function removeExercise(id: string) {
    setExerciseIds((prev) => {
      const next = (prev ?? []).filter((x) => x !== id);
      onSave(next);
      return next;
    });
  }

  // rAF-throttled, direct-DOM-transform drag — see ActiveSession's identical
  // fix for why: calling `setDragOrder` (a full re-render of every row) on
  // EVERY raw pointermove event, which fires far faster than the screen can
  // paint, was enough dropped frames to read as "the drag isn't smooth, it
  // blocks/stalls partway through". Now the expensive reorder only happens
  // when the target slot actually changes.
  function handleDragPointerDown(id: string, e: React.PointerEvent) {
    e.stopPropagation();
    e.preventDefault();
    if (dragStateRef.current) return;
    const pointerId = e.pointerId;
    const order = exerciseIds ?? [];
    const index = order.indexOf(id);
    const elOrNull = rowRefs.current.get(id);
    if (!elOrNull || index < 0) return;
    const el: HTMLElement = elOrNull;

    const startRect = el.getBoundingClientRect();
    const neighborId = order[index + 1] ?? order[index - 1];
    const neighborEl = neighborId ? rowRefs.current.get(neighborId) : undefined;
    const slotHeight = neighborEl ? Math.abs(neighborEl.getBoundingClientRect().top - startRect.top) || startRect.height + 8 : startRect.height + 8;
    const startOrder = order;
    const n = startOrder.length;
    const posOrder = startOrder.map((_, i) => i); // indices into startOrder, in current visual order
    let currentSlot = index;

    dragStateRef.current = { id };
    setDraggingId(id);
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
      if (!dragStateRef.current) return;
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
        setDragOrder(posOrder.map((i) => startOrder[i]));
      }

      const committedShift = (currentSlot - index) * slotHeight;
      el.style.transform = `translateY(${y - startY - committedShift}px) scale(1.02)`;
    }

    function onMove(ev: PointerEvent) {
      if (ev.pointerId !== pointerId || !dragStateRef.current) return;
      ev.preventDefault();
      latestY = ev.clientY;
      if (rafId == null) rafId = requestAnimationFrame(processFrame);
    }

    function onUp(ev: PointerEvent) {
      if (ev.pointerId !== pointerId) return;
      dragStateRef.current = null;
      if (rafId != null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      setDraggingId(null);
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
      setDragOrder(null);
      setExerciseIds(finalOrder);
      onSave(finalOrder);
    }

    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  const order = dragOrder ?? exerciseIds ?? [];
  const visibleOrder = showAll ? order : order.slice(0, COLLAPSED_COUNT);
  const hiddenCount = order.length - visibleOrder.length;

  return (
    <div className="flex flex-col gap-2.5">
      <div className="rounded-[20px] overflow-hidden" style={{ background: "var(--color-neutral-900)" }}>
        <div className="grid gap-x-2 items-center text-[11px] font-semibold px-3.5 py-2" style={{ gridTemplateColumns: GRID_COLS, color: "var(--color-neutral-500)" }}>
          <span className="flex items-center gap-1.5">
            Exercise
            <button
              onClick={() => setInfoOpen((v) => !v)}
              aria-label="What do these numbers mean?"
              className="w-4 h-4 rounded-full flex items-center justify-center"
              style={{ color: "var(--color-neutral-600)" }}
            >
              <Info size={12} weight="bold" />
            </button>
          </span>
          <span className="text-right">1RM</span>
          <span className="text-right">3RM</span>
          <span className="text-right">5RM</span>
        </div>
        {infoOpen && (
          <div className="flex flex-col gap-2 px-3.5 py-3 animate-gt-rise" style={{ borderTop: "1px solid var(--color-neutral-800)" }}>
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full flex items-center justify-center shrink-0" style={{ background: "color-mix(in oklab, var(--color-accent) 18%, transparent)" }}>
                <Trophy size={13} weight="fill" color="var(--color-accent)" />
              </span>
              <span className="text-xs" style={{ color: "var(--color-neutral-300)" }}>
                1RM/3RM/5RM: heaviest weight ever lifted for that many reps.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full flex items-center justify-center shrink-0" style={{ background: "var(--color-neutral-800)" }}>
                <Sparkle size={13} weight="fill" color="var(--color-neutral-400)" />
              </span>
              <span className="text-xs" style={{ color: "var(--color-neutral-300)" }}>
                ~ means estimated from other sets, not tested directly yet.
              </span>
            </div>
          </div>
        )}
        <div className="flex flex-col">
          {visibleOrder.map((id) => {
            const ex = exerciseById(id);
            const r = rows.get(id);
            const dragging = draggingId === id;
            return (
              <SwipeToDelete key={id} rounded={false} onDelete={() => removeExercise(id)}>
                <div
                  ref={(el) => {
                    if (el) rowRefs.current.set(id, el);
                    else rowRefs.current.delete(id);
                  }}
                  className="grid gap-x-2 items-center px-3.5 py-2.5"
                  style={{
                    gridTemplateColumns: GRID_COLS,
                    borderTop: "1px solid var(--color-neutral-800)",
                    background: dragging ? "var(--color-surface)" : undefined,
                    // `transform` deliberately never set via React here — see
                    // ActiveSession's identical drag fix for why.
                    position: dragging ? "relative" : undefined,
                    zIndex: dragging ? 10 : undefined,
                    boxShadow: dragging ? "var(--shadow-md)" : undefined,
                    transition: dragging ? "none" : "transform 0.15s ease",
                  }}
                >
                  <div
                    className="flex items-center gap-2 min-w-0 pr-1"
                    style={{ cursor: "pointer" }}
                    onClick={() => !draggingId && navigate(`/exercise/${id}`)}
                  >
                    {order.length > 1 && (
                      <span
                        onPointerDown={(e) => handleDragPointerDown(id, e)}
                        onClick={(e) => e.stopPropagation()}
                        aria-label="Drag to reorder"
                        className="shrink-0 -ml-1 flex items-center justify-center w-5 h-8"
                        style={{ color: "var(--color-neutral-600)", touchAction: "none" }}
                      >
                        <DotsSixVertical size={14} weight="bold" />
                      </span>
                    )}
                    <span className="w-7 h-7 shrink-0 rounded-full overflow-hidden" style={{ background: "var(--color-neutral-900)" }}>
                      <EntityImage name={ex?.name ?? "Exercise"} imageUrl={ex?.imageUrl} thumbPath={ex?.thumbPath} demoImageUrl={ex?.demoImageUrl} />
                    </span>
                    <span className="flex-1 min-w-0 text-[13px] font-medium leading-tight line-clamp-2">{ex?.name ?? "Unknown exercise"}</span>
                  </div>
                  <span className="text-[13px] font-semibold text-right" style={{ color: "var(--color-accent)" }}>
                    {/* Falls back to the Epley estimate when there's no logged
                        literal single yet — a program that never schedules a
                        true 1-rep set (e.g. the Power Split, whose heaviest
                        sets are triples/fives) would otherwise show "-"
                        forever despite the lifter clearly getting stronger. */}
                    {loading ? "…" : r?.oneRMActual == null && r?.oneRM != null ? `~${formatMax(r.oneRM, unit)}` : formatMax(r?.oneRMActual ?? null, unit)}
                  </span>
                  <span className="text-[13px] text-right" style={{ color: "var(--color-neutral-300)" }}>
                    {loading ? "…" : formatMax(r?.threeRM ?? null, unit)}
                  </span>
                  <span className="text-[13px] text-right" style={{ color: "var(--color-neutral-300)" }}>
                    {loading ? "…" : formatMax(r?.fiveRM ?? null, unit)}
                  </span>
                </div>
              </SwipeToDelete>
            );
          })}
          {order.length === 0 && (
            <EmptyState
              icon={Trophy}
              title="No lifts tracked"
              message="Add a lift to start tracking your PRs."
              action={{ label: "Add a lift", onClick: () => setAdding(true) }}
            />
          )}
        </div>
        {hiddenCount > 0 && (
          <button
            onClick={() => setShowAll(true)}
            className="w-full flex items-center justify-center gap-1.5 text-xs font-semibold py-2.5"
            style={{ borderTop: "1px solid var(--color-neutral-800)", color: "var(--color-accent)" }}
          >
            Show all exercises ({order.length})
            <CaretDown size={12} />
          </button>
        )}
        {showAll && order.length > COLLAPSED_COUNT && (
          <button
            onClick={() => setShowAll(false)}
            className="w-full flex items-center justify-center gap-1.5 text-xs font-semibold py-2.5"
            style={{ borderTop: "1px solid var(--color-neutral-800)", color: "var(--color-neutral-400)" }}
          >
            Show less
            <CaretDown size={12} style={{ transform: "rotate(180deg)" }} />
          </button>
        )}
      </div>

      {adding ? (
        <ExercisePicker single swipeLayout onAdd={([ex]) => addExercise(ex)} onCancel={() => setAdding(false)} />
      ) : (
        <button
          onClick={() => setAdding(true)}
          className="w-full h-10 rounded-full text-sm flex items-center justify-center gap-1.5"
          style={{ border: "1px dashed var(--color-neutral-700)", color: "var(--color-neutral-400)" }}
        >
          <Plus size={14} /> Add exercise
        </button>
      )}
    </div>
  );
});
