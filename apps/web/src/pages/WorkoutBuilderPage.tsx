import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowsClockwise, DotsSixVertical, HandPointing, Info, MagicWand, Plus, Shuffle, SlidersHorizontal, Trash } from "@phosphor-icons/react";
import type { Exercise } from "@gym-tracker/shared";
import { addDayToProgram, addEntry, addSet, createCustomProgram, createSession, getExercises } from "../api";
import { AddToRoutineModal } from "../components/AddToRoutineModal";
import { DropdownMenu } from "../components/DropdownMenu";
import { EntityImage } from "../components/EntityImage";
import { ExercisePicker } from "../components/ExercisePicker";
import { EquipmentFilterSheet } from "../components/EquipmentFilterSheet";
import { SwipeBlocks } from "../components/SwipeBlocks";
import { getMuscleCoverExercise } from "../lib/muscleCover";
import { saveReturnScroll, consumeReturnScroll } from "../lib/returnScroll";
import { useMuscleRecoveryInfo } from "../lib/useMuscleRecovery";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";
import { useT } from "../i18n/I18nContext";

interface PlanItem {
  exercise: Exercise;
  sets: number;
  reps: number;
}

interface PersistedState {
  mode: "choose" | "plan";
  seed: number;
  planIds: Array<{ exerciseId: string; sets: number; reps: number }>;
}

const STORAGE_KEY = "gt-workout-builder";

function loadPersisted(): PersistedState | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as PersistedState) : null;
  } catch {
    return null;
  }
}

function savePersisted(state: PersistedState) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // storage unavailable — builder just won't survive a picker round-trip
  }
}

function clearPersisted() {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

function setsFor(e: Exercise): { sets: number; reps: number } {
  const compound = e.category === "compound" && !e.isTimed;
  return { sets: compound ? 4 : 3, reps: e.isTimed ? 45 : compound ? 6 : 10 };
}

// Seeded shuffle so "Shuffle" gives a different-feeling pick each tap without
// being truly random (same seed -> same order, useful for debugging/tests).
function seededShuffle<T>(arr: T[], seed: number): T[] {
  const a = arr.slice();
  let s = seed || 1;
  for (let i = a.length - 1; i > 0; i--) {
    s = (s * 9301 + 49297) % 233280;
    const j = Math.floor((s / 233280) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// "Suggest a workout from ready muscles" — ported from the new design's
// `V.rb`. A real route (not an overlay) reached from `MuscleRecovery`'s
// "Build a workout from ready muscles" button, per the user's "told u it
// needs to be separate page" correction. "Add exercises from library"
// navigates to `/workout/library/pick` (a real route too) instead of
// stacking another overlay on top; the in-progress plan survives that
// round-trip via `sessionStorage` (see `PersistedState` above), since
// navigating away and back is a real unmount/remount of this page.
export default function WorkoutBuilderPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const hasFloatingBar = useActiveWorkoutBar();
  const { t, tRaw } = useT();
  const { info } = useMuscleRecoveryInfo();
  const [library, setLibrary] = useState<Exercise[]>([]);
  const [mode, setMode] = useState<"choose" | "plan">(() => loadPersisted()?.mode ?? "choose");
  const [seed, setSeed] = useState(() => loadPersisted()?.seed ?? 1);
  const [plan, setPlan] = useState<PlanItem[]>([]);
  const [planRestored, setPlanRestored] = useState(false);
  const [showAddToRoutine, setShowAddToRoutine] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dragState = useRef<{ index: number } | null>(null);
  const rowRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  // True only while intentionally navigating to "Add from library" and back
  // — the one case where the in-progress plan should survive this page
  // unmounting. Anything else (closing the page, switching tabs via the
  // bottom nav) clears the persisted plan on unmount, so a leftover
  // in-progress build doesn't resurface the next time "Build a workout" is
  // opened for what's meant to be a fresh, separate one.
  const preservingRef = useRef(false);
  const scrollRestoredRef = useRef(false);
  const [filterEquipment, setFilterEquipment] = useState<string[]>([]);
  const [equipmentSheetOpen, setEquipmentSheetOpen] = useState(false);
  // The setup step shown between tapping "Suggest a workout" and actually
  // generating one — asks how many exercises per trainable muscle and which
  // equipment to prefer, so the suggestion reflects a real choice instead of
  // the previous "generate blindly from whatever's ready" heuristic. Not
  // persisted through the library-picker round trip (nothing to restore —
  // it's a one-shot step, not in-progress plan data).
  const [showSetup, setShowSetup] = useState(false);
  const [setupCounts, setSetupCounts] = useState<Record<string, number>>({});
  // Which plan slot is currently choosing a replacement exercise, if any.
  const [swappingIndex, setSwappingIndex] = useState<number | null>(null);

  useEffect(() => {
    return () => {
      if (!preservingRef.current) clearPersisted();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    getExercises().then(setLibrary).catch((e) => setError(e.message));
  }, []);

  // Resolve the persisted plan's exercise ids against the now-loaded library,
  // and separately pick up any ids handed back by `ExercisePickerPage`.
  //
  // This page unmounts/remounts on that round-trip (a real route change), so
  // `plan` starts empty again here — the previously-picked-ids-get-dropped
  // bug happened because the old code merged new picks straight into that
  // empty `plan` instead of restoring the persisted one first, making it
  // look like "add from another muscle" replaced the plan instead of
  // appending to it.
  useEffect(() => {
    if (!library.length) return;
    const picked = (location.state as { pickedExerciseIds?: string[] } | null)?.pickedExerciseIds;

    if (!planRestored) {
      const persisted = loadPersisted();
      const restored: PlanItem[] = persisted?.planIds.length
        ? persisted.planIds
            .map((p) => {
              const exercise = library.find((e) => e.id === p.exerciseId);
              return exercise ? { exercise, sets: p.sets, reps: p.reps } : null;
            })
            .filter((p): p is PlanItem => !!p)
        : [];

      if (picked) {
        const toAdd = picked
          .filter((id) => !restored.some((p) => p.exercise.id === id))
          .map((id) => library.find((e) => e.id === id))
          .filter((e): e is Exercise => !!e);
        setPlan([...restored, ...toAdd.map((e) => ({ exercise: e, ...setsFor(e) }))]);
        setMode("plan");
        navigate(location.pathname, { replace: true, state: null });
      } else if (restored.length) {
        setPlan(restored);
      }
      setPlanRestored(true);
      return;
    }

    if (picked) {
      const toAdd = picked.filter((id) => !plan.some((p) => p.exercise.id === id)).map((id) => library.find((e) => e.id === id)).filter((e): e is Exercise => !!e);
      if (toAdd.length) setPlan((prev) => [...prev, ...toAdd.map((e) => ({ exercise: e, ...setsFor(e) }))]);
      setMode("plan");
      navigate(location.pathname, { replace: true, state: null });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [library, location.state]);

  // Restores scroll after returning from "Add from library" — deferred until
  // the plan list has actually been resolved/re-rendered (right after mount
  // it's still empty while `library` and the persisted plan load), so the
  // page is tall enough to reach the saved position.
  useEffect(() => {
    if (!planRestored || scrollRestoredRef.current) return;
    scrollRestoredRef.current = true;
    const y = consumeReturnScroll();
    if (y) requestAnimationFrame(() => window.scrollTo(0, y));
  }, [planRestored]);

  useEffect(() => {
    if (!planRestored) return;
    savePersisted({ mode, seed, planIds: plan.map((p) => ({ exerciseId: p.exercise.id, sets: p.sets, reps: p.reps })) });
  }, [mode, seed, plan, planRestored]);

  const { readyTags, note } = useMemo(() => {
    if (!info) return { readyTags: [] as string[], note: "" };
    const tags = Object.keys(info);
    let ready = tags.filter((tag) => info[tag as keyof typeof info].hl <= 0);
    if (ready.length) return { readyTags: ready, note: "" };
    ready = tags.filter((tag) => info[tag as keyof typeof info].hl <= 24);
    if (ready.length) return { readyTags: ready, note: t("builder.noteUnder24h") };
    const closest = tags.slice().sort((a, b) => info[a as keyof typeof info].hl - info[b as keyof typeof info].hl)[0];
    return { readyTags: closest ? [closest] : [], note: closest ? t("builder.noteStillRecovering") : "" };
  }, [info]);

  const candidates = useMemo(
    () =>
      library.filter((e) => {
        if (!readyTags.includes(e.muscleGroups[0]?.toLowerCase() ?? "")) return false;
        if (filterEquipment.length && !(e.equipment && filterEquipment.includes(e.equipment))) return false;
        return true;
      }),
    [library, readyTags, filterEquipment]
  );
  const availableEquipment = useMemo(
    () => new Set(library.filter((e) => readyTags.includes(e.muscleGroups[0]?.toLowerCase() ?? "")).map((e) => e.equipment).filter((e): e is string => !!e)),
    [library, readyTags]
  );

  function countFor(tag: string): number {
    return setupCounts[tag] ?? 2;
  }

  // Per-muscle exercise counts, drawn separately for each ready muscle (not
  // one combined pool capped at 6) — that's the whole point of asking: a
  // user who wants 3 chest exercises and 1 triceps exercise gets exactly
  // that, not whatever the old "6 total, one heuristic" cap happened to pick.
  //
  // Starred exercises (the user's own library favorites) go first in the
  // pool, ahead of the compound/accessory split — the suggestion should
  // reflect what the user actually reaches for, falling back to the normal
  // heuristic only to fill out whatever count isn't covered by favorites.
  function generate(withSeed: number) {
    const picked: Exercise[] = [];
    for (const tag of readyTags) {
      const pool = candidates.filter((e) => (e.muscleGroups[0]?.toLowerCase() ?? "") === tag);
      const favorites = seededShuffle(pool.filter((e) => e.isFavorite), withSeed + tag.length);
      const compounds = seededShuffle(pool.filter((e) => !e.isFavorite && e.category === "compound"), withSeed + tag.length + 3);
      const accessories = seededShuffle(pool.filter((e) => !e.isFavorite && e.category !== "compound"), withSeed + tag.length + 7);
      picked.push(...[...favorites, ...compounds, ...accessories].slice(0, countFor(tag)));
    }
    return picked.map((e) => ({ exercise: e, ...setsFor(e) }));
  }

  function suggest() {
    setPlan(generate(seed));
    setMode("plan");
    setShowSetup(false);
  }

  function shuffle() {
    const nextSeed = seed + 1;
    setSeed(nextSeed);
    setPlan(generate(nextSeed));
  }

  // Reorder-as-you-cross-midpoint drag, now with the dragged row actually
  // following the pointer in real time (previous version only swapped two
  // rows the instant the midpoint was crossed with zero visual feedback
  // during the drag itself — on both a mouse and a finger, a small, cautious
  // drag that never quite crossed that midpoint looked exactly like "nothing
  // happens", which is what kept getting reported as broken across every
  // platform tested). The dragged row's `transform` is driven directly via
  // the DOM ref rather than through React state/JSX `style` — React only
  // ever touches style properties it's told to manage, so as long as
  // `transform`/`boxShadow`/`opacity`/`zIndex` are never set from the JSX
  // style object for this row, setting them imperatively here survives the
  // re-renders triggered by `setPlan` on every swap without being clobbered.
  //
  // `committedShift` tracks how far the dragged row's *natural* (untransformed)
  // layout position has moved so far because of completed swaps; the applied
  // transform is always `pointerDelta - committedShift`, which is what keeps
  // the row visually glued to the pointer with zero jump at the instant of a
  // swap (the swap changes the row's natural position by exactly one slot,
  // and committedShift absorbs exactly that amount).
  //
  // Listeners are attached to `window` (not relying on `setPointerCapture` on
  // the handle) so every move/up for this pointer is seen no matter what
  // element ends up physically under it mid-drag.
  function handleHandleDown(e: React.PointerEvent, index: number) {
    // Ignore a second pointerdown while a drag is already active — some
    // devices (notably touchscreen laptops, which is exactly "Brave on a
    // laptop") fire BOTH a real touch pointer sequence AND a synthetic
    // compatibility-mouse pointer sequence for one physical drag gesture.
    if (dragState.current) return;
    e.preventDefault();
    const pointerId = e.pointerId;
    const el = rowRefs.current[index];
    if (!el) return;

    // Everything needed to compute the dragged row's target slot is measured
    // ONCE, here, at drag start — `startPlan`/`order`/`currentSlot` below are
    // then updated purely from local pointer math for the rest of the drag,
    // never by re-reading the DOM. The previous version re-queried
    // `rowRefs.current[i].getBoundingClientRect()` on every frame to detect a
    // midpoint crossing, and used the result to mutate `d.index` synchronously
    // — but `setPlan` + the resulting DOM reorder are asynchronous, so a
    // second rAF frame could (and reproducibly did, confirmed with an
    // automated drag test) fire before React had committed the previous
    // frame's reorder. That frame then measured rows that were still in their
    // OLD positions while comparing against an already-advanced `d.index`,
    // which could re-trigger a "crossed" detection against the same neighbor
    // repeatedly — observed as the dragged row's transform sawtoothing
    // (climbing smoothly, then suddenly dropping by ~one slot height) while
    // the actual plan order never changed at all. Computing the target slot
    // directly from `(pointerY - baseTop) / slotHeight` removes that
    // dependency entirely: the result only depends on values fixed at drag
    // start plus the current pointer position, so it can never go stale
    // relative to React's render timing.
    const startRect = el.getBoundingClientRect();
    const neighbor = rowRefs.current[index + 1] ?? rowRefs.current[index - 1];
    const slotHeight = neighbor ? Math.abs(neighbor.getBoundingClientRect().top - startRect.top) || startRect.height + 6 : startRect.height + 6;
    const firstRowTop = (rowRefs.current[0] ?? el).getBoundingClientRect().top;
    const startPlan = plan;
    const n = startPlan.length;
    const order = startPlan.map((_, i) => i); // indices into startPlan, in current visual order
    let currentSlot = index;

    dragState.current = { index };
    setDraggingIndex(index);
    const startY = e.clientY;
    let latestY = e.clientY;
    let rafId: number | null = null;

    el.style.transition = "none";
    el.style.zIndex = "5";
    el.style.position = "relative";
    el.style.boxShadow = "0 8px 20px rgba(0,0,0,0.35)";
    el.style.opacity = "0.92";

    // Lock page scroll only for the duration of the drag — the page must be
    // able to scroll normally the rest of the time (that's the other half of
    // this bug: a permanent scroll lock with no inner scroll container was
    // also hiding the buttons below the plan list). Locking only while
    // dragging also stops the browser's own scroll/rubber-band gesture from
    // competing with the reorder gesture.
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    // Runs once per animation frame (via rAF) using whatever the latest
    // pointer position was — raw pointermove can fire far faster than the
    // screen refreshes.
    function processFrame() {
      rafId = null;
      if (!dragState.current) return;
      const y = latestY;

      let desiredSlot = Math.round((y - firstRowTop - slotHeight / 2) / slotHeight);
      if (desiredSlot < 0) desiredSlot = 0;
      if (desiredSlot > n - 1) desiredSlot = n - 1;

      if (desiredSlot !== currentSlot) {
        const originalIdx = order[currentSlot];
        order.splice(currentSlot, 1);
        order.splice(desiredSlot, 0, originalIdx);
        currentSlot = desiredSlot;
        setPlan(order.map((i) => startPlan[i]));
        dragState.current.index = currentSlot;
        setDraggingIndex(currentSlot);
      }

      const committedShift = (currentSlot - index) * slotHeight;
      el!.style.transform = `translateY(${y - startY - committedShift}px) scale(1.02)`;
    }

    function onMove(ev: PointerEvent) {
      if (ev.pointerId !== pointerId) return;
      if (!dragState.current) return;
      ev.preventDefault();
      latestY = ev.clientY;
      if (rafId == null) rafId = requestAnimationFrame(processFrame);
    }

    function onUp(ev: PointerEvent) {
      if (ev.pointerId !== pointerId) return;
      dragState.current = null;
      if (rafId != null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      setDraggingIndex(null);
      document.body.style.overflow = prevOverflow;
      // Snap back with NO transition — by this point `committedShift` already
      // equals the row's full natural-position shift, so clearing the
      // transform puts it exactly in its real (already-reordered) flex slot.
      // A trailing animation here was the "doesn't lock into place, keeps
      // moving" bug: the already-reordered sibling rows snap into their new
      // positions instantly (no transition applied to them), so animating
      // only the dropped row's return-to-zero over 150ms made it visibly
      // drift to its spot after every other row had already settled, reading
      // as the whole list still being in motion.
      el!.style.transition = "none";
      el!.style.transform = "";
      el!.style.boxShadow = "";
      el!.style.opacity = "";
      el!.style.zIndex = "";
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    }

    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  function goViewInLibrary(exerciseId: string) {
    preservingRef.current = true;
    saveReturnScroll();
    navigate(`/exercise/${exerciseId}`);
  }

  function removeAt(i: number) {
    setPlan((prev) => prev.filter((_, k) => k !== i));
  }

  function replaceAt(i: number, exercise: Exercise) {
    setPlan((prev) => prev.map((p, k) => (k === i ? { exercise, ...setsFor(exercise) } : p)));
    setSwappingIndex(null);
  }

  // One-tap swap for "another exercise, same muscle" — unlike Replace
  // (which hands the user the picker to choose freely), this just draws
  // again from the same candidate pool `generate()` uses: favorites first,
  // then compounds, then accessories, excluding whatever's already in the
  // plan so it can't just hand back a duplicate.
  function regenerateAt(i: number) {
    const current = plan[i].exercise;
    const tag = current.muscleGroups[0]?.toLowerCase() ?? "";
    const usedIds = new Set(plan.map((p) => p.exercise.id));
    const pool = library.filter((e) => {
      if ((e.muscleGroups[0]?.toLowerCase() ?? "") !== tag) return false;
      if (usedIds.has(e.id)) return false;
      if (filterEquipment.length && !(e.equipment && filterEquipment.includes(e.equipment))) return false;
      return true;
    });
    if (!pool.length) return;
    const favorites = pool.filter((e) => e.isFavorite);
    const compounds = pool.filter((e) => !e.isFavorite && e.category === "compound");
    const accessories = pool.filter((e) => !e.isFavorite && e.category !== "compound");
    const ordered = favorites.length ? favorites : compounds.length ? compounds : accessories;
    const pick = ordered[Math.floor(Math.random() * ordered.length)];
    replaceAt(i, pick);
  }


  const totalSets = plan.reduce((sum, p) => sum + p.sets, 0);
  const summary = `${plan.length} ${plan.length === 1 ? t("builder.exercise") : t("builder.exercises")} · ${totalSets} ${t("builder.sets")} · ${t("builder.about")} ${plan.length * 9} ${t("builder.min")}`;

  async function startWorkout() {
    if (!plan.length) return;
    setStarting(true);
    setError(null);
    try {
      const session = await createSession({ name: "Ready-muscle workout" });
      for (const p of plan) {
        const entry = await addEntry(session.id, { exerciseId: p.exercise.id });
        for (let i = 0; i < p.sets; i++) await addSet(entry.id, { weight: 0, reps: p.reps });
      }
      clearPersisted();
      navigate(`/session/${session.id}`, { replace: true });
    } catch (e) {
      setError((e as Error).message);
      setStarting(false);
    }
  }

  function buildPlanDay() {
    return { label: "Ready muscles", exercises: plan.map((p) => ({ exerciseId: p.exercise.id, sets: Array.from({ length: p.sets }, () => ({ targetReps: p.reps })) })) };
  }

  async function addToRoutine(programIds: string[]) {
    setShowAddToRoutine(false);
    try {
      const day = buildPlanDay();
      for (const id of programIds) await addDayToProgram(id, day);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // "No routines yet" branch — builds one straight from the current plan
  // instead of dead-ending the user out of this flow.
  async function createRoutineFromPlan(name: string) {
    setShowAddToRoutine(false);
    try {
      await createCustomProgram({ name, days: [buildPlanDay()] });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function close() {
    clearPersisted();
    navigate(-1);
  }

  return (
    <div
      className={`min-h-screen max-w-lg mx-auto flex flex-col gap-3.5 p-4 ${mode === "plan" ? (hasFloatingBar ? "pb-[184px]" : "pb-28") : "pb-10"}`}
      style={{ background: "var(--color-bg)", color: "var(--color-text)" }}
    >
      <div className="flex items-center gap-3">
        <button onClick={close} aria-label={t("builder.close")} className="w-11 h-11 rounded-full flex items-center justify-center shrink-0" style={{ background: "var(--color-surface)" }}>
          <ArrowLeft size={18} />
        </button>
        <div className="text-[22px] font-semibold leading-tight" style={{ fontFamily: "var(--font-display)" }}>
          {t("builder.title")}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-[11px] tracking-[0.08em] uppercase" style={{ color: "var(--color-neutral-500)" }}>
          {t("builder.trainingToday")}
        </span>
        <div className="flex flex-wrap gap-2">
          {readyTags.map((tag) => {
            const cover = getMuscleCoverExercise(tag, library);
            return (
              <span
                key={tag}
                className="flex items-center gap-2 h-10 pl-1.5 pr-3.5 rounded-full text-[13px] font-semibold"
                style={{ background: "color-mix(in oklab, var(--color-accent) 10%, var(--color-surface))", border: "1px solid color-mix(in oklab, var(--color-accent) 30%, var(--color-neutral-800))" }}
              >
                <span className="w-7 h-7 rounded-full overflow-hidden shrink-0" style={{ background: "var(--color-neutral-900)" }}>
                  {cover && <EntityImage name={cover.name} imageUrl={cover.imageUrl} thumbPath={cover.thumbPath} demoImageUrl={cover.demoImageUrl} />}
                </span>
                {tRaw(`muscles.${tag}`)}
              </span>
            );
          })}
        </div>
        {note && (
          <span className="text-xs" style={{ color: "var(--color-neutral-400)" }}>
            {note}
          </span>
        )}
      </div>

      {error && (
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      {showSetup ? (
        <div className="flex flex-col gap-3">
          <span className="text-[15px] font-semibold">{t("builder.setupTitle")}</span>

          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] tracking-[0.08em] uppercase" style={{ color: "var(--color-neutral-500)" }}>
              {t("builder.preferredEquipment")}
            </span>
            <button
              onClick={() => setEquipmentSheetOpen(true)}
              className="h-10 px-3.5 rounded-full text-sm flex items-center justify-between gap-1.5"
              style={{
                border: `1px solid ${filterEquipment.length ? "var(--color-accent)" : "var(--color-divider)"}`,
                color: filterEquipment.length ? "var(--color-accent)" : "var(--color-text)",
              }}
            >
              <span className="truncate">{filterEquipment.length ? filterEquipment.map((e) => tRaw(`equipment.${e}`)).join(", ") : t("library.allEquipment")}</span>
              <SlidersHorizontal size={13} weight="bold" className="shrink-0" />
            </button>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] tracking-[0.08em] uppercase" style={{ color: "var(--color-neutral-500)" }}>
              {t("builder.exercisesPerMuscle")}
            </span>
            {readyTags.map((tag) => (
              <div key={tag} className="flex items-center justify-between gap-2 py-1.5">
                <span className="text-sm capitalize">{tRaw(`muscles.${tag}`)}</span>
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setSetupCounts((prev) => ({ ...prev, [tag]: Math.max(1, countFor(tag) - 1) }))}
                    aria-label={t("builder.fewerExercises")}
                    className="w-8 h-8 rounded-full flex items-center justify-center"
                    style={{ background: "var(--color-surface)" }}
                  >
                    −
                  </button>
                  <span className="w-5 text-center text-sm font-semibold">{countFor(tag)}</span>
                  <button
                    onClick={() => setSetupCounts((prev) => ({ ...prev, [tag]: Math.min(8, countFor(tag) + 1) }))}
                    aria-label={t("builder.moreExercises")}
                    className="w-8 h-8 rounded-full flex items-center justify-center"
                    style={{ background: "var(--color-surface)" }}
                  >
                    +
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="flex gap-2 mt-1">
            <button onClick={() => setShowSetup(false)} className="flex-1 h-12 rounded-full text-sm" style={{ border: "1px solid var(--color-divider)" }}>
              {t("common.cancel")}
            </button>
            <button onClick={suggest} className="btn-primary flex-[1.4] h-12 text-sm font-semibold">
              {t("builder.generateWorkout")}
            </button>
          </div>
        </div>
      ) : mode === "choose" ? (
        <div className="flex flex-col gap-2.5">
          <button onClick={() => setShowSetup(true)} className="flex items-center gap-3.5 p-[18px] rounded-[24px] text-left animate-gt-rise" style={{ background: "var(--neon)", color: "#0a0a0a" }}>
            <span className="w-12 h-12 rounded-full flex items-center justify-center shrink-0" style={{ background: "#0a0a0a" }}>
              <MagicWand size={22} weight="fill" color="var(--neon)" />
            </span>
            <span className="flex flex-col gap-0.5">
              <span className="text-lg font-semibold">{t("builder.suggestWorkout")}</span>
              <span className="text-[13px]" style={{ opacity: 0.7 }}>
                {t("builder.suggestWorkoutDesc")}
              </span>
            </span>
          </button>
          <button
            onClick={() => {
              setPlan([]);
              setMode("plan");
              preservingRef.current = true;
              saveReturnScroll();
              navigate("/workout/library/pick", { state: { returnTo: "/workout/builder", initialMuscleGroups: readyTags } });
            }}
            className="flex items-center gap-3.5 p-[18px] rounded-[24px] text-left animate-gt-rise"
            style={{
              background: "linear-gradient(165deg, color-mix(in oklab, #38bdf8 20%, var(--color-surface)) 0%, var(--color-surface) 46%)",
              border: "1px solid color-mix(in oklab, #38bdf8 35%, var(--color-neutral-800))",
            }}
          >
            <span className="w-12 h-12 rounded-full flex items-center justify-center shrink-0" style={{ background: "color-mix(in oklab, #38bdf8 25%, var(--color-neutral-900))" }}>
              <HandPointing size={22} weight="fill" color="#38bdf8" />
            </span>
            <span className="flex flex-col gap-0.5">
              <span className="text-lg font-semibold" style={{ color: "#38bdf8" }}>
                {t("builder.pickOwn")}
              </span>
              <span className="text-[13px]" style={{ color: "var(--color-neutral-400)" }}>
                {t("builder.pickOwnDesc")}
              </span>
            </span>
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[15px] font-semibold">{t("builder.suggestedWorkout")}</span>
            <span className="text-xs" style={{ color: "var(--color-neutral-400)" }}>
              {summary}
            </span>
          </div>
          <div className="flex flex-col gap-2">
            {plan.length > 0 && (
              <SwipeBlocks
                items={plan}
                blockSize={3}
                renderItem={(p, i) => (
                  <div
                    key={p.exercise.id}
                    ref={(el) => (rowRefs.current[i] = el)}
                    className="flex items-center gap-2.5 py-2.5 pl-2 pr-1.5 rounded-2xl animate-gt-rise"
                    style={{ background: "var(--color-surface)", position: "relative", minHeight: 92 }}
                  >
                    <div
                      role="button"
                      tabIndex={0}
                      aria-label={t("builder.dragToReorder")}
                      className="w-9 h-11 -ml-2 flex items-center justify-center shrink-0"
                      style={{ color: "var(--color-neutral-400)", cursor: "grab", touchAction: "none", userSelect: "none", WebkitUserSelect: "none" }}
                      onPointerDown={(e) => handleHandleDown(e, i)}
                    >
                      <DotsSixVertical size={18} weight="bold" style={{ pointerEvents: "none" }} />
                    </div>
                    <span
                      onClick={() => goViewInLibrary(p.exercise.id)}
                      className="w-14 h-14 rounded-xl shrink-0 overflow-hidden"
                      style={{ background: "var(--color-neutral-900)", cursor: "pointer" }}
                    >
                      <EntityImage name={p.exercise.name} imageUrl={p.exercise.imageUrl} thumbPath={p.exercise.thumbPath} demoImageUrl={p.exercise.demoImageUrl} />
                    </span>
                    <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                      <span className="text-[15px] font-medium leading-snug line-clamp-2 min-h-[2.4em]">{p.exercise.name}</span>
                      <span className="text-xs capitalize" style={{ color: "var(--color-neutral-500)" }}>
                        {tRaw(`muscles.${p.exercise.muscleGroups[0]?.toLowerCase() ?? "Unassigned"}`)}
                      </span>
                      <span className="text-[13px] font-semibold" style={{ color: "var(--color-accent)" }}>
                        {p.sets} × {p.exercise.isTimed ? "45s" : p.reps}
                      </span>
                    </span>
                    <DropdownMenu
                      items={[
                        {
                          label: t("builder.replaceExercise"),
                          icon: <ArrowsClockwise size={16} />,
                          onSelect: () => setSwappingIndex(i),
                        },
                        {
                          label: t("builder.regenerate"),
                          icon: <Shuffle size={16} />,
                          onSelect: () => regenerateAt(i),
                        },
                        {
                          label: t("library.viewInLibrary"),
                          icon: <Info size={16} />,
                          onSelect: () => goViewInLibrary(p.exercise.id),
                        },
                        {
                          label: t("builder.removeExercise"),
                          icon: <Trash size={16} />,
                          onSelect: () => removeAt(i),
                          danger: true,
                        },
                      ]}
                    />
                  </div>
                )}
              />
            )}
            {swappingIndex != null && (
              <ExercisePicker
                single
                initialMuscleGroups={
                  plan[swappingIndex]?.exercise.muscleGroups[0] ? [plan[swappingIndex].exercise.muscleGroups[0].toLowerCase()] : undefined
                }
                onAdd={([newExercise]) => replaceAt(swappingIndex, newExercise)}
                onCancel={() => setSwappingIndex(null)}
              />
            )}
            {plan.length === 0 && (
              <p className="text-sm py-3 text-center" style={{ color: "var(--color-neutral-500)" }}>
                {t("builder.noExercisesYet")}
              </p>
            )}
          </div>
          <button
            onClick={() => {
              preservingRef.current = true;
              saveReturnScroll();
              navigate("/workout/library/pick", {
                state: { returnTo: "/workout/builder", excludeIds: plan.map((p) => p.exercise.id) },
              });
            }}
            className="h-11 rounded-full text-sm flex items-center justify-center gap-1.5"
            style={{ border: "1px dashed var(--color-neutral-700)", color: "var(--color-neutral-200)" }}
          >
            <Plus size={14} /> {t("builder.addFromLibrary")}
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button onClick={shuffle} className="h-11 rounded-full text-sm flex items-center justify-center gap-1.5" style={{ border: "1px solid var(--color-neutral-700)" }}>
              <Shuffle size={15} /> {t("builder.shuffle")}
            </button>
            <button onClick={() => setShowAddToRoutine(true)} disabled={!plan.length} className="h-11 rounded-full text-sm flex items-center justify-center gap-1.5 disabled:opacity-40" style={{ border: "1px solid var(--color-neutral-700)" }}>
              <Plus size={15} /> {t("builder.addToRoutine")}
            </button>
          </div>
          <button
            onClick={() => setMode("choose")}
            className="w-full flex items-center justify-center gap-1.5 h-11 rounded-full text-sm font-semibold"
            style={{ border: "1px solid var(--color-accent)", color: "var(--color-accent)", background: "color-mix(in oklab, var(--neon) 10%, transparent)" }}
          >
            <ArrowLeft size={15} weight="bold" /> {t("builder.backToOptions")}
          </button>

          {/* Floating so the primary action is always reachable without
              scrolling back down a long plan list — same pattern as
              CreateRoutine's save button. */}
          {createPortal(
            <div className="fixed left-4 right-4 bottom-4 z-30 max-w-lg mx-auto">
              <button onClick={startWorkout} disabled={!plan.length || starting} className="btn-primary w-full h-[54px] text-base" style={{ boxShadow: "var(--shadow-md)" }}>
                {starting ? t("builder.starting") : t("builder.startWorkout")}
              </button>
            </div>,
            document.body
          )}
        </div>
      )}

      {showAddToRoutine && (
        <AddToRoutineModal onConfirm={addToRoutine} onCreateNew={createRoutineFromPlan} onCancel={() => setShowAddToRoutine(false)} />
      )}
      {equipmentSheetOpen && (
        <EquipmentFilterSheet
          exercises={library}
          selected={filterEquipment}
          available={availableEquipment}
          onToggle={(eq) => setFilterEquipment((prev) => (prev.includes(eq) ? prev.filter((x) => x !== eq) : [...prev, eq]))}
          onClear={() => setFilterEquipment([])}
          onClose={() => setEquipmentSheetOpen(false)}
          resultCount={candidates.length}
        />
      )}
    </div>
  );
}
