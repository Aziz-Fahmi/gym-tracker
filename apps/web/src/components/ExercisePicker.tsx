import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { MagnifyingGlass, Info, Check, Star } from "@phosphor-icons/react";
import type { Exercise } from "@gym-tracker/shared";
import { getExercises } from "../api";
import { useExerciseFilters } from "../lib/useExerciseFilters";
import { EntityImage } from "./EntityImage";
import { MuscleGroupFilterSheet } from "./MuscleGroupFilterSheet";
import { EquipmentFilterSheet } from "./EquipmentFilterSheet";
import { saveReturnScroll } from "../lib/returnScroll";
import { saveDraft, loadDraft, clearDraft } from "../lib/pageDraft";
import { ClearButton } from "./ClearButton";
import { SwipeBlocks } from "./SwipeBlocks";
import { useT } from "../i18n/I18nContext";

// Multi-select mode keys its in-progress checklist off the host page's path —
// "View in library" is a real route change (the whole page this picker lives
// in unmounts), so without this, checking a few boxes then peeking at an
// exercise's detail page and coming back wiped every checkbox. Also
// continuously autosaved (not just when navigating away) so a plain page
// refresh doesn't lose the picks/filters either.
function draftKey(): string {
  return `exercise-picker:${window.location.pathname}`;
}

export function ExercisePicker({
  onAdd,
  onCancel,
  single = false,
  recentExerciseIds,
  swipeLayout = false,
  initialMuscleGroups,
  defaultScope,
}: {
  onAdd: (exercises: Exercise[]) => void;
  onCancel: () => void;
  // Used for "swap this exercise" — tapping a row picks it immediately
  // instead of checking it off for a batch "Add (N)" action.
  single?: boolean;
  // Most-recently-used exercise ids, most recent first — when given, these
  // float to the top of the list (in this order) ahead of everything else,
  // so "recent exercises" is a real ordering, not just whatever the library
  // happens to return.
  recentExerciseIds?: string[];
  // PR table's add-exercise flow only (per the user's explicit scope
  // decision — other callers, e.g. the full-library "Add exercises" picker
  // or mid-workout swap, keep the scrollable list since swiping through
  // 1000+ exercises 3-at-a-time with no scrollbar would be painful there).
  // Pages the (already search/filtered) results 3-at-a-time via SwipeBlocks,
  // same gesture as StartWorkout's split-day preview, instead of a scroll
  // list.
  swipeLayout?: boolean;
  // Pre-seeds the muscle-group filter — e.g. the workout builder's "Replace
  // exercise" action opens this already scoped to the exercise being
  // replaced, instead of a blind full-library search. Only applies to
  // `single` mode (batch mode always restores from its own saved draft).
  initialMuscleGroups?: string[];
  // Picking a couple of "showcase" exercises (e.g. Account's profile card)
  // doesn't need the full 1300+-exercise browser dumped on screen by
  // default — with this set, an empty search starts scoped to just
  // favorites + `recentExerciseIds`, with a link to fall back to the full
  // library. Typing a search always searches everything, same as normal.
  defaultScope?: "favoritesAndRecent";
}) {
  const navigate = useNavigate();
  const { t, tRaw } = useT();
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const restoredDraft = single
    ? null
    : loadDraft<{ selectedIds: string[]; query: string; muscleGroups?: string[]; equipment?: string[]; favoritesOnly?: boolean }>(draftKey());
  const [query, setQuery] = useState(restoredDraft?.query ?? "");
  const [selectedIds, setSelectedIds] = useState<string[]>(restoredDraft?.selectedIds ?? []);
  const [error, setError] = useState<string | null>(null);
  const [muscleSheetOpen, setMuscleSheetOpen] = useState(false);
  const [equipmentSheetOpen, setEquipmentSheetOpen] = useState(false);
  const [showAll, setShowAll] = useState(!defaultScope);
  // Every exercise ever seen across searches, keyed by id — `exercises`
  // itself gets replaced wholesale on each new search, so checking a box
  // under one query then typing a different search to find an exercise from
  // another muscle used to drop the earlier pick from `handleAdd`'s lookup
  // (it filtered the *current* search results, which no longer contained
  // it) — only ever "adding" whatever was in the last search typed.
  const seenExercisesRef = useRef<Map<string, Exercise>>(new Map());
  // True only while intentionally navigating to "View in library" and back —
  // the one case where this draft should survive the picker unmounting.
  // Anything else that makes the picker unmount (closing the host page
  // entirely, switching tabs via the bottom nav, browser back) clears it, so
  // a filter/search set while building one workout can't resurface days
  // later in a totally unrelated, "virgin" one.
  const preservingRef = useRef(false);

  useEffect(() => {
    return () => {
      if (!single && !preservingRef.current) clearDraft(draftKey());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
    muscleGroups: initialMuscleGroups ?? restoredDraft?.muscleGroups,
    equipment: restoredDraft?.equipment,
    favoritesOnly: restoredDraft?.favoritesOnly,
  });

  // Continuous autosave — survives a hard refresh, not just a route change.
  useEffect(() => {
    if (!single) saveDraft(draftKey(), { selectedIds, query, muscleGroups: selectedMuscleGroups, equipment: selectedEquipment, favoritesOnly });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [single, selectedIds, query, selectedMuscleGroups, selectedEquipment, favoritesOnly]);

  function goViewInLibrary(exerciseId: string) {
    preservingRef.current = true;
    saveReturnScroll();
    navigate(`/exercise/${exerciseId}`);
  }

  useEffect(() => {
    getExercises({ search: query || undefined })
      .then((exs) => {
        setExercises(exs);
        for (const ex of exs) seenExercisesRef.current.set(ex.id, ex);
      })
      .catch((e) => setError(e.message));
  }, [query]);

  function toggleSelected(id: string) {
    if (single) {
      const ex = exercises.find((e) => e.id === id);
      if (ex) onAdd([ex]);
      return;
    }
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function handleAdd() {
    const chosen = selectedIds.map((id) => seenExercisesRef.current.get(id)).filter((e): e is Exercise => !!e);
    if (!single) clearDraft(draftKey());
    onAdd(chosen);
  }

  function handleCancel() {
    if (!single) clearDraft(draftKey());
    onCancel();
  }

  const orderedExercises = recentExerciseIds
    ? (() => {
        const rank = new Map(recentExerciseIds.map((exId, i) => [exId, i]));
        return [...filteredExercises].sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity));
      })()
    : filteredExercises;

  // Scoped down to favorites + recent when the caller asked for it and the
  // user hasn't typed a search or asked to see everything — falls back to
  // the full list on its own if that subset is empty (a brand-new account
  // with nothing favorited yet shouldn't hit a dead end).
  const isScoped = !!defaultScope && !showAll && !query.trim();
  const scopedExercises = isScoped ? orderedExercises.filter((e) => e.isFavorite || recentExerciseIds?.includes(e.id)) : orderedExercises;
  const visibleExercises = isScoped && scopedExercises.length > 0 ? scopedExercises : orderedExercises;
  const isActuallyScoped = isScoped && scopedExercises.length > 0;

  function renderRow(ex: Exercise) {
    const isSelected = !single && selectedIds.includes(ex.id);
    const primaryMuscle = ex.muscleGroups[0];
    return (
      <div
        key={ex.id}
        onClick={() => toggleSelected(ex.id)}
        className="flex items-center gap-3 p-2 rounded-2xl cursor-pointer active:scale-[0.98] transition-transform duration-150"
        style={{ background: isSelected ? "color-mix(in oklab, var(--neon) 14%, transparent)" : "transparent" }}
      >
        <span className="relative w-16 h-16 rounded-xl shrink-0 overflow-hidden">
          <EntityImage name={ex.name} imageUrl={ex.imageUrl} thumbPath={ex.thumbPath} demoImageUrl={ex.demoImageUrl} />
          {isSelected && (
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
  }

  return (
    <div className="rounded-[18px] p-3.5" style={{ background: "var(--color-surface)" }}>
      {error && (
        <p className="text-xs mb-2" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}
      <div className="relative mb-2.5">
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

      {!defaultScope && (
        <div className="flex gap-2 mb-2.5">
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
      )}

      {isActuallyScoped && (
        <div className="flex items-center justify-between mb-2.5 px-0.5">
          <span className="text-[12px]" style={{ color: "var(--color-neutral-500)" }}>
            {t("library.favoritesAndRecent")}
          </span>
          <button onClick={() => setShowAll(true)} className="text-[12px] font-semibold" style={{ color: "var(--color-accent)" }}>
            {t("library.browseFullLibrary")}
          </button>
        </div>
      )}

      {visibleExercises.length === 0 ? (
        <p className="text-sm px-2.5 py-2 mb-2.5" style={{ color: "var(--color-neutral-500)" }}>
          {t("library.noExercisesFoundShort")}
        </p>
      ) : swipeLayout ? (
        <div className="mb-2.5">
          <SwipeBlocks items={visibleExercises} blockSize={3} renderItem={(ex) => renderRow(ex)} />
        </div>
      ) : (
        <div className="flex flex-col gap-1.5 max-h-[65vh] overflow-y-auto mb-2.5">{visibleExercises.map((ex) => renderRow(ex))}</div>
      )}

      <div className="flex gap-2">
        <button onClick={handleCancel} className="flex-1 h-10 rounded-full text-sm" style={{ border: "1px solid var(--color-divider)" }}>
          {t("common.cancel")}
        </button>
        {!single && (
          <button onClick={handleAdd} disabled={selectedIds.length === 0} className="btn-primary flex-1 h-10 text-sm">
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
          resultCount={filteredExercises.length}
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
          resultCount={filteredExercises.length}
        />
      )}
    </div>
  );
}
