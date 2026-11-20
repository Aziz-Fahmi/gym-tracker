import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, Barbell, Check, Info, MagnifyingGlass, Star } from "@phosphor-icons/react";
import type { Exercise } from "@gym-tracker/shared";
import { getExercises, listSessions } from "../api";
import { useExerciseFilters } from "../lib/useExerciseFilters";
import { EntityImage } from "../components/EntityImage";
import { EmptyState } from "../components/FeedSection";
import { ClearButton } from "../components/ClearButton";
import { MuscleGroupFilterSheet } from "../components/MuscleGroupFilterSheet";
import { EquipmentFilterSheet } from "../components/EquipmentFilterSheet";
import { saveReturnScroll, consumeReturnScroll } from "../lib/returnScroll";
import { saveDraft, loadDraft, clearDraft } from "../lib/pageDraft";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";
import { useT } from "../i18n/I18nContext";

const DRAFT_KEY = "exercise-picker-page";

interface Draft {
  selectedIds: string[];
  query: string;
  muscleGroups: string[];
  equipment: string[];
  favoritesOnly?: boolean;
}

// "Build a workout"'s own exercise picker — a real route (not an overlay),
// reached via `navigate("/workout/library/pick", { state: { returnTo } })`.
// Same filters/row design as the embedded `ExercisePicker` component (big
// square photo, full name, tap-to-select, info button to view in library)
// so the two don't feel like different pickers.
export default function ExercisePickerPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { t, tRaw } = useT();
  // The floating workout bar (FloatingWorkoutBar.tsx) is a global, portaled
  // `position: fixed` pill that stays mounted while a workout's in progress
  // — including on this page, reached mid-workout via "+ Add exercise". It
  // sat on the exact same bottom-3.5 band as this page's own sticky
  // Cancel/Add bar (no bottom Nav here to clear instead), covering it
  // entirely once a lifter had anything selected.
  const hasFloatingBar = useActiveWorkoutBar();
  const returnTo = (location.state as { returnTo?: string } | null)?.returnTo ?? "/workout/builder";
  const excludeIds = (location.state as { excludeIds?: string[] } | null)?.excludeIds ?? [];
  // "Replace this exercise" callers (ActiveSession's live-workout swap) want
  // a single tap to immediately pick and return, instead of the normal
  // multi-select + "Add" button flow — `meta` is opaque here and just
  // round-trips back to the caller via the returned navigate's state (e.g.
  // which entry is being replaced), so this page doesn't need to know what's
  // in it.
  const single = (location.state as { single?: boolean } | null)?.single ?? false;
  const meta = (location.state as { meta?: unknown } | null)?.meta;
  // Seeds the muscle-group filter when arriving fresh from the "ready
  // muscles" workout builder — ignored once a draft exists (e.g. coming
  // back from "View in library") so it never clobbers a filter the user
  // already set themselves.
  const initialMuscleGroups = (location.state as { initialMuscleGroups?: string[] } | null)?.initialMuscleGroups;

  const restoredDraft = loadDraft<Draft>(DRAFT_KEY);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  // Every exercise object ever seen across searches, keyed by id — `exercises`
  // itself gets REPLACED by each new search (so a previous query's results
  // are gone from it), but a selection made under one search term needs to
  // still resolve when `handleAdd`/`pickOne` fire after the user has since
  // searched for something else. Without this, selecting across more than
  // one search term silently dropped the earlier picks: `selectedIds` still
  // had them, but `exercises.filter(e => selectedIds.includes(e.id))` could
  // no longer find their full Exercise objects in the now-different list.
  const knownExercisesRef = useRef(new Map<string, Exercise>());
  const [query, setQuery] = useState(restoredDraft?.query ?? "");
  const [selectedIds, setSelectedIds] = useState<string[]>(restoredDraft?.selectedIds ?? []);
  const [error, setError] = useState<string | null>(null);
  const [muscleSheetOpen, setMuscleSheetOpen] = useState(false);
  const [equipmentSheetOpen, setEquipmentSheetOpen] = useState(false);
  const scrollRestoredRef = useRef(false);
  // Most-recently-trained exercises, most recent first — floated to the top
  // of the list below (ahead of filters-aside) so the default view reads as
  // "your recent exercises," not an alphabetical dump of the whole library.
  const [recentExerciseIds, setRecentExerciseIds] = useState<string[]>([]);

  useEffect(() => {
    listSessions()
      .then((sessions) => {
        const sorted = [...sessions].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        const seen = new Set<string>();
        const ids: string[] = [];
        for (const s of sorted) {
          for (const e of s.entries) {
            if (!seen.has(e.exercise.id)) {
              seen.add(e.exercise.id);
              ids.push(e.exercise.id);
            }
          }
        }
        setRecentExerciseIds(ids);
      })
      .catch(() => {});
  }, []);
  // True only while intentionally navigating to "View in library" and back —
  // see ExercisePicker.tsx's identical comment for why this (and not just
  // clearing on unmount unconditionally) is needed.
  const preservingRef = useRef(false);

  const {
    selectedMuscleGroups,
    selectedEquipment,
    favoritesOnly,
    toggleMuscleGroup,
    toggleEquipment,
    toggleFavoritesOnly,
    clearMuscleGroups,
    clearEquipment,
    availableEquipment,
    filteredExercises,
  } = useExerciseFilters(exercises, {
    muscleGroups: restoredDraft?.muscleGroups ?? initialMuscleGroups,
    equipment: restoredDraft?.equipment,
    favoritesOnly: restoredDraft?.favoritesOnly,
  });

  useEffect(() => {
    getExercises({ search: query || undefined })
      .then((result) => {
        setExercises(result);
        for (const ex of result) knownExercisesRef.current.set(ex.id, ex);
      })
      .catch((e) => setError(e.message));
  }, [query]);

  // Continuous autosave — survives a hard refresh, not just a route change.
  useEffect(() => {
    saveDraft(DRAFT_KEY, { selectedIds, query, muscleGroups: selectedMuscleGroups, equipment: selectedEquipment, favoritesOnly });
  }, [selectedIds, query, selectedMuscleGroups, selectedEquipment, favoritesOnly]);

  useEffect(() => {
    return () => {
      if (!preservingRef.current) clearDraft(DRAFT_KEY);
    };
  }, []);

  // Deferred until `exercises` has actually populated — on mount the list is
  // still empty (the fetch is async), so scrolling immediately just gets
  // clamped back to 0 by a page that isn't tall enough yet.
  useEffect(() => {
    if (scrollRestoredRef.current) return;
    if (exercises.length === 0) return;
    scrollRestoredRef.current = true;
    const y = consumeReturnScroll();
    if (!y) return;
    let attempts = 0;
    const id = setInterval(() => {
      attempts += 1;
      window.scrollTo(0, y);
      const reached = document.documentElement.scrollHeight - window.innerHeight >= y - 2;
      if (reached || attempts >= 20) clearInterval(id);
    }, 60);
  }, [exercises]);

  const selectable = useMemo(() => {
    const base = filteredExercises.filter((e) => !excludeIds.includes(e.id));
    if (recentExerciseIds.length === 0) return base;
    const rank = new Map(recentExerciseIds.map((exId, i) => [exId, i]));
    return [...base].sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity));
  }, [filteredExercises, excludeIds, recentExerciseIds]);

  function toggleSelected(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function goViewInLibrary(exerciseId: string) {
    preservingRef.current = true;
    saveReturnScroll();
    navigate(`/exercise/${exerciseId}`);
  }

  function handleAdd() {
    clearDraft(DRAFT_KEY);
    // Full objects, not just ids — so a consumer like ActiveSession can add
    // them straight away without a second getExercises() round trip just to
    // resolve what was already sitting right here. Resolved from the
    // accumulated map (not the current `exercises` list) so picks made under
    // an earlier search term aren't lost once the list has moved on — see
    // knownExercisesRef's own comment.
    const pickedExercises = selectedIds.map((id) => knownExercisesRef.current.get(id)).filter((e): e is Exercise => !!e);
    navigate(returnTo, { replace: true, state: { pickedExerciseIds: selectedIds, pickedExercises, meta } });
  }

  function pickOne(ex: Exercise) {
    clearDraft(DRAFT_KEY);
    navigate(returnTo, { replace: true, state: { pickedExerciseIds: [ex.id], pickedExercises: [ex], meta } });
  }

  return (
    <div className="min-h-screen max-w-lg mx-auto flex flex-col animate-gt-page" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      {/* Sticky so the search box and filter pills stay reachable while
          scrolling a long exercise list, instead of having to scroll back up
          every time you want to change a filter — same treatment as the
          live session's own sticky header. */}
      <div className="sticky top-0 z-20 flex flex-col gap-3 p-4 pb-3" style={{ background: "var(--color-bg)" }}>
        <div className="flex items-center gap-3">
          <button onClick={() => navigate(-1)} aria-label={t("common.cancel")} className="w-11 h-11 rounded-full flex items-center justify-center shrink-0" style={{ background: "var(--color-surface)" }}>
            <ArrowLeft size={18} />
          </button>
          <div className="text-[22px] font-semibold" style={{ fontFamily: "var(--font-display)" }}>
            {single ? t("library.replaceExercise") : t("library.addExercise")}
          </div>
        </div>
        {single && (
          <p className="text-[13px]" style={{ color: "var(--color-neutral-500)" }}>
            {t("library.tapToReplace")}
          </p>
        )}

        <div className="relative">
          <MagnifyingGlass size={15} style={{ position: "absolute", left: 14, top: 13, color: "var(--color-neutral-500)" }} />
          <input
            autoFocus
            placeholder={t("library.searchPlaceholder")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full h-10 pl-9 pr-8 rounded-xl text-sm outline-none"
            style={{ background: "var(--color-neutral-900)", color: "var(--color-text)" }}
          />
          {query && <ClearButton onClear={() => setQuery("")} style={{ right: 10 }} />}
        </div>

        <div className="flex gap-2">
          <button
            onClick={() => setEquipmentSheetOpen(true)}
            className="flex-1 min-w-0 h-9 px-3.5 rounded-full text-[13px] font-medium truncate"
            style={{
              background: selectedEquipment.length ? "var(--neon)" : "var(--color-neutral-900)",
              color: selectedEquipment.length ? "#0a0a0a" : "var(--color-text)",
            }}
          >
            {selectedEquipment.length ? selectedEquipment.map((e) => tRaw(`equipment.${e}`)).join(", ") : t("library.allEquipment")}
          </button>
          <button
            onClick={() => setMuscleSheetOpen(true)}
            className="flex-1 min-w-0 h-9 px-3.5 rounded-full text-[13px] font-medium truncate"
            style={{
              background: selectedMuscleGroups.length ? "var(--neon)" : "var(--color-neutral-900)",
              color: selectedMuscleGroups.length ? "#0a0a0a" : "var(--color-text)",
            }}
          >
            {selectedMuscleGroups.length ? selectedMuscleGroups.map((m) => tRaw(`muscles.${m}`)).join(", ") : t("library.allMuscleGroups")}
          </button>
          <button
            onClick={toggleFavoritesOnly}
            aria-label={t("library.favoritesOnly")}
            title={t("library.favoritesOnly")}
            className="shrink-0 w-9 h-9 rounded-full flex items-center justify-center"
            style={{
              background: favoritesOnly ? "var(--neon)" : "var(--color-neutral-900)",
              color: favoritesOnly ? "#0a0a0a" : "var(--color-text)",
            }}
          >
            <Star size={15} weight={favoritesOnly ? "fill" : "regular"} />
          </button>
        </div>
      </div>

      <div className="flex-1 px-4 pb-2 flex flex-col gap-3">
        {error && (
          <p className="text-xs" style={{ color: "var(--danger)" }}>
            {error}
          </p>
        )}

        {selectable.length > 0 ? (
          <div className="flex flex-col gap-1.5 animate-gt-rise">
            {selectable.map((ex) => {
              const isSelected = selectedIds.includes(ex.id);
              const primaryMuscle = ex.muscleGroups[0];
              return (
                <div
                  key={ex.id}
                  onClick={() => (single ? pickOne(ex) : toggleSelected(ex.id))}
                  className="flex items-center gap-3 p-2 rounded-2xl cursor-pointer active:scale-[0.98] transition-transform duration-150"
                  style={{ background: isSelected ? "color-mix(in oklab, var(--neon) 14%, transparent)" : "transparent" }}
                >
                  <span className="relative w-16 h-16 rounded-xl shrink-0 overflow-hidden">
                    <EntityImage name={ex.name} imageUrl={ex.imageUrl} thumbPath={ex.thumbPath} demoImageUrl={ex.demoImageUrl} />
                    {!single && isSelected && (
                      <span className="absolute top-1 right-1 w-5 h-5 rounded-full flex items-center justify-center" style={{ background: "var(--neon)" }}>
                        <Check size={12} weight="bold" color="#0a0a0a" />
                      </span>
                    )}
                  </span>
                  <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                    <span className="text-[15px] font-medium leading-snug">{ex.name}</span>
                    {primaryMuscle && (
                      <span className="text-xs capitalize" style={{ color: "var(--color-neutral-500)" }}>
                        {tRaw(`muscles.${primaryMuscle}`)}
                      </span>
                    )}
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      goViewInLibrary(ex.id);
                    }}
                    aria-label={t("library.viewInLibrary")}
                    title={t("library.viewInLibrary")}
                    className="shrink-0 w-8 h-8 rounded-full flex items-center justify-center"
                    style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-400)" }}
                  >
                    <Info size={16} />
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <EmptyState icon={Barbell} title={t("library.noExercisesFound")} message={t("library.noExercisesFoundDesc")} />
        )}
      </div>

      {/* `bottom: 0`, always — shifting the whole bar up to clear the
          floating pill (instead of padding it) left a gap between the two
          where the scrollable list underneath showed through, since nothing
          covered that band. Padding the bar's own bottom instead keeps its
          solid background spanning all the way to the true screen edge,
          behind the floating pill, while still pushing the buttons up clear
          of it. */}
      <div
        className="sticky bottom-0 flex gap-2 p-4 pt-2"
        style={{ paddingBottom: hasFloatingBar ? 96 : 16, background: "var(--color-bg)", borderTop: "1px solid var(--color-neutral-800)" }}
      >
        <button onClick={() => navigate(-1)} className="flex-1 h-11 rounded-full text-sm" style={{ border: "1px solid var(--color-divider)" }}>
          {t("common.cancel")}
        </button>
        {!single && (
          <button onClick={handleAdd} disabled={selectedIds.length === 0} className="btn-primary flex-1 h-11 text-sm">
            {t("library.addExercises")} {selectedIds.length > 0 ? `(${selectedIds.length})` : ""}
          </button>
        )}
      </div>

      {muscleSheetOpen && (
        <MuscleGroupFilterSheet
          exercises={exercises}
          selected={selectedMuscleGroups}
          onToggle={toggleMuscleGroup}
          onClear={clearMuscleGroups}
          onClose={() => setMuscleSheetOpen(false)}
          resultCount={selectable.length}
        />
      )}
      {equipmentSheetOpen && (
        <EquipmentFilterSheet
          exercises={exercises}
          selected={selectedEquipment}
          available={availableEquipment}
          onToggle={toggleEquipment}
          onClear={clearEquipment}
          onClose={() => setEquipmentSheetOpen(false)}
          resultCount={selectable.length}
        />
      )}
    </div>
  );
}
