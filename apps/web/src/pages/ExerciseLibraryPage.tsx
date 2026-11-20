import { Fragment, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { Exercise } from "@gym-tracker/shared";
import { MagnifyingGlass, SlidersHorizontal, Plus, X, ArrowLeft, Barbell, Check, PencilSimple, Star, Tag, Trash } from "@phosphor-icons/react";
import {
  createExercise,
  deleteExercise,
  favoriteExercise,
  getExercises,
  getUser,
  setExerciseMarkedForRemoval,
  unfavoriteExercise,
  updateExercise,
  UserDto,
} from "../api";
import { BackButton } from "../components/BackButton";
import { Nav } from "../components/Nav";
import { DropdownMenu } from "../components/DropdownMenu";
import { EntityImage } from "../components/EntityImage";
import { EmptyState } from "../components/FeedSection";
import { ClearButton } from "../components/ClearButton";
import { useConfirm } from "../components/ConfirmDialog";
import { MUSCLE_GROUPS, EQUIPMENT_OPTIONS } from "../lib/exerciseOptions";
import { useExerciseFilters } from "../lib/useExerciseFilters";
import { EquipmentFilterSheet } from "../components/EquipmentFilterSheet";
import { saveReturnScroll, consumeReturnScroll, hasPendingReturnScroll } from "../lib/returnScroll";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";
import { useT } from "../i18n/I18nContext";
import { NAME_MAX_LENGTH, useCharLimitWarning } from "../lib/inputLimits";
import { InlineFieldWarning } from "../components/Toast";

interface ExerciseForm {
  id: string | null;
  name: string;
  category: string;
  muscleGroup: string;
  equipment: string;
  isTimed: boolean;
  imageUrl: string | null;
}

// Deliberately NOT the dataset's raw `primaryMuscles`/`secondaryMuscles`
// fields — those use ~150 granular anatomical tags (e.g. "lats", "rear
// deltoids", "hip flexors") that mostly fall outside our 12-tag taxonomy, so
// looking them up in the `muscles.*` translation dictionary silently fell
// back to the raw key ("muscles.lats"), which `capitalize` then rendered as
// literal text like "Muscles.lats" in front of the exercise name. Every
// exercise's `muscleGroups` column, by contrast, is curated down to exactly
// the 12 canonical tags this page's tiles/translations are built around — so
// it's the only field both overview tiles and drilldown counts/labels agree on.
function primaryMuscleOf(ex: Exercise): string {
  return ex.muscleGroups[0] ?? "Other";
}

// Picked by hand so the muscle-group overview tiles always show a familiar,
// representative lift rather than whatever happened to have a picture first
// — deliberately decoupled from the tile's actual `muscleGroups[0]` grouping
// (e.g. the dataset's primary target for Barbell Deadlift is "glutes", but
// "back" is the more recognizable category to show it under in a tile grid).
const MUSCLE_COVER_EXERCISE: Record<string, string> = {
  back: "Barbell Deadlift",
  chest: "Barbell Bench Press",
  calves: "Lever Seated Calf Raise",
  biceps: "Dumbbell Alternate Biceps Curl",
  core: "3/4 Sit-Up",
  forearms: "Dumbbell Standing One Arm Reverse Curl",
  glutes: "Barbell Lying Lifting (On Hip)",
  hamstrings: "Lever Lying Leg Curl",
  quads: "Lever Leg Extension",
  shoulders: "Barbell Standing Wide Military Press",
  triceps: "Cable Pushdown",
  traps: "Lever Shrug",
  stretches: "Hamstring Stretch",
};

// Navigating to an exercise's detail page is a real route change, so this
// page unmounts — without this, coming back from it always lands back on
// "all muscles" with an empty search and the page scrolled to the top
// instead of wherever you actually were. Session-scoped (not localStorage):
// a stale drill-down/search shouldn't survive into a future app visit.
const SCROLL_STATE_KEY = "gt-exercise-library-state";

interface LibraryScrollState {
  query: string;
  activeMuscle: string | null;
  selectedEquipment: string[];
  favoritesOnly?: boolean;
}

function loadLibraryState(): LibraryScrollState | null {
  try {
    const raw = sessionStorage.getItem(SCROLL_STATE_KEY);
    return raw ? (JSON.parse(raw) as LibraryScrollState) : null;
  } catch {
    return null;
  }
}

const emptyForm: ExerciseForm = {
  id: null,
  name: "",
  category: "compound",
  muscleGroup: MUSCLE_GROUPS[0],
  equipment: EQUIPMENT_OPTIONS[0],
  isTimed: false,
  imageUrl: null,
};

// Shared by both the "add new" form (rendered at the top of the page) and the
// inline "edit" form (rendered directly below the exercise being edited, in
// its grid row, instead of scrolled away at the top where it'd be
// disconnected from what's actually being changed).
function ExerciseFormCard({
  form,
  setForm,
  saving,
  onSave,
  onCancel,
  onPhotoChange,
}: {
  form: ExerciseForm;
  setForm: (f: ExerciseForm) => void;
  saving: boolean;
  onSave: () => void;
  onCancel: () => void;
  onPhotoChange: (file: File | undefined) => void;
}) {
  const { t, tRaw } = useT();
  const nameWarning = useCharLimitWarning(form.name, NAME_MAX_LENGTH);
  return (
    <div className="rounded-[18px] p-3.5 flex flex-col gap-3 animate-gt-rise" style={{ background: "var(--color-surface)" }}>
      <div className="flex items-center gap-3">
        <div className="w-16 h-16">
          <EntityImage name={form.name || "exercise"} imageUrl={form.imageUrl} />
        </div>
        <label className="text-[13px] cursor-pointer" style={{ color: "var(--color-accent)" }}>
          {t("library.changePhoto")}
          <input type="file" accept="image/*" className="hidden" onChange={(e) => onPhotoChange(e.target.files?.[0])} />
        </label>
      </div>
      <div className="relative">
        <input
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          onKeyDown={nameWarning.onKeyDown}
          maxLength={NAME_MAX_LENGTH}
          placeholder={t("library.exerciseName")}
          className="w-full h-[46px] px-4 rounded-[14px] text-[15px] outline-none"
          style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)", color: "var(--color-text)" }}
        />
        {nameWarning.warning && <InlineFieldWarning message={`${NAME_MAX_LENGTH} character limit`} onDone={nameWarning.dismiss} />}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <select
          value={form.category}
          onChange={(e) => setForm({ ...form, category: e.target.value })}
          className="h-[46px] px-3 rounded-[14px] text-sm capitalize"
          style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)", color: "var(--color-text)" }}
        >
          {/* Older custom exercises may have been saved with a free-text category
              (e.g. "Triceps") that predates this compound/accessory dropdown — keep
              it selectable so editing doesn't silently show/save the wrong value. */}
          {form.category !== "compound" && form.category !== "accessory" && (
            <option value={form.category}>{form.category}</option>
          )}
          <option value="compound">{t("library.compound")}</option>
          <option value="accessory">{t("library.accessory")}</option>
        </select>
        <select
          value={form.equipment}
          onChange={(e) => setForm({ ...form, equipment: e.target.value })}
          className="h-[46px] px-3 rounded-[14px] text-sm capitalize"
          style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)", color: "var(--color-text)" }}
        >
          {!EQUIPMENT_OPTIONS.includes(form.equipment) && <option value={form.equipment}>{form.equipment}</option>}
          {EQUIPMENT_OPTIONS.map((eq) => (
            <option key={eq} value={eq}>
              {tRaw(`equipment.${eq}`)}
            </option>
          ))}
        </select>
      </div>
      <select
        value={form.muscleGroup}
        onChange={(e) => setForm({ ...form, muscleGroup: e.target.value })}
        className="h-[46px] px-3 rounded-[14px] text-sm capitalize"
        style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)", color: "var(--color-text)" }}
      >
        {!MUSCLE_GROUPS.includes(form.muscleGroup) && <option value={form.muscleGroup}>{form.muscleGroup}</option>}
        {MUSCLE_GROUPS.map((mg) => (
          <option key={mg} value={mg}>
            {tRaw(`muscles.${mg}`)}
          </option>
        ))}
      </select>
      <label className="flex items-center gap-2.5 text-sm cursor-pointer">
        <input type="checkbox" checked={form.isTimed} onChange={(e) => setForm({ ...form, isTimed: e.target.checked })} className="w-[18px] h-[18px]" style={{ accentColor: "var(--color-accent)" }} />
        {t("library.timedCheckbox")}
      </label>
      <div className="flex gap-2 justify-end">
        <button onClick={onCancel} className="h-10 px-4 rounded-full text-sm" style={{ border: "1px solid var(--color-divider)" }}>
          {t("common.cancel")}
        </button>
        <button onClick={onSave} disabled={saving || !form.name.trim()} className="btn-primary h-10 px-4 text-sm">
          {t("common.save")}
        </button>
      </div>
    </div>
  );
}

export default function ExerciseLibraryPage() {
  const navigate = useNavigate();
  const hasFloatingBar = useActiveWorkoutBar();
  const { t, tRaw } = useT();
  const [searchParams] = useSearchParams();
  const { confirm, dialog } = useConfirm();
  // Read once per mount — an explicit `?muscle=` deep link (fresh navigation
  // from MuscleRecovery) always wins over a stale session-restored drill-down.
  const restoredRef = useRef(loadLibraryState());
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [query, setQuery] = useState(() => restoredRef.current?.query ?? "");
  const [equipmentSheetOpen, setEquipmentSheetOpen] = useState(false);
  // Pre-filtered drill-down when arriving from `MuscleRecovery`'s "just
  // browse {muscle} exercises" menu option (?muscle=<tag>), or restored from
  // where you left off before tapping into an exercise's detail page.
  const [activeMuscle, setActiveMuscle] = useState<string | null>(
    () => searchParams.get("muscle") ?? restoredRef.current?.activeMuscle ?? null
  );
  const [form, setForm] = useState<ExerciseForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRestoredRef = useRef(false);
  // Captured once at mount, before consumeReturnScroll() clears it — a
  // returning visit skips the per-card rise-in animation so it doesn't fight
  // the scroll-restore loop below for the same frames.
  const isReturningRef = useRef(hasPendingReturnScroll());
  const [user, setUser] = useState<UserDto | null>(null);
  // Admin-only "mark exercises for a later cleanup pass" mode — tapping a
  // card tags/untags it instead of opening its detail page. Nothing gets
  // deleted here; this just builds the list to review later.
  const [selectMode, setSelectMode] = useState(false);
  const [markedOnly, setMarkedOnly] = useState(false);

  useEffect(() => {
    getUser()
      .then(setUser)
      .catch(() => {});
  }, []);

  // Everyone can view the shared library, but only an admin can edit/delete
  // it; a custom exercise stays editable only by whoever created it.
  function canManage(ex: Exercise) {
    if (!user) return false;
    if (user.isAdmin) return true;
    return ex.isCustom && ex.createdById === user.id;
  }

  const {
    selectedEquipment,
    favoritesOnly,
    toggleEquipment,
    toggleFavoritesOnly,
    clearEquipment,
    availableEquipment,
    filteredExercises,
  } = useExerciseFilters(exercises, { equipment: restoredRef.current?.selectedEquipment, favoritesOnly: restoredRef.current?.favoritesOnly });

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  // Persist query/muscle/filters so returning from an exercise's detail page
  // (a real unmount+remount of this page) restores the drill-down instead of
  // resetting it. Scroll position itself is handled separately below, via
  // the same `saveReturnScroll`/`consumeReturnScroll` pair every other list
  // page in the app uses (Progress, FindFriends, CreateRoutine, etc.) —
  // that one's proven to work; this page's own from-scratch scroll-restore
  // attempt (saved on unmount, replayed on a timer) never reliably did.
  useEffect(() => {
    return () => {
      const state: LibraryScrollState = { query, activeMuscle, selectedEquipment, favoritesOnly };
      try {
        sessionStorage.setItem(SCROLL_STATE_KEY, JSON.stringify(state));
      } catch {
        // storage unavailable — just won't survive the round-trip
      }
    };
  }, [query, activeMuscle, selectedEquipment, favoritesOnly]);

  // Deferred until `exercises` has actually populated — on mount the list is
  // still empty (the fetch is async), so scrolling immediately would just
  // get clamped back to 0 by a page that isn't tall enough yet. Re-applies
  // on an interval rather than a single rAF since the grid's image tiles
  // keep growing the page height for a bit after that first populate too.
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

  function refresh() {
    getExercises({ search: query || undefined }).then(setExercises).catch((e) => setError(e.message));
  }

  async function handleSave() {
    if (!form || !form.name.trim()) return;
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        category: form.category as Exercise["category"],
        muscleGroups: [form.muscleGroup],
        equipment: form.equipment,
        isTimed: form.isTimed,
        imageUrl: form.imageUrl,
      };
      if (form.id) await updateExercise(form.id, payload);
      else await createExercise(payload);
      setForm(null);
      refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleFavorite(ex: Exercise) {
    // Updates the flag in place instead of `refresh()`-ing the whole list —
    // the API always sorts favorites to the front, so refetching after every
    // toggle reshuffled the grid out from under the user's finger (reading as
    // "it jumped to the top of the page" even though the scroll position
    // itself never moved). The re-sort still applies next time the list is
    // actually reloaded (new search, muscle change, fresh mount).
    try {
      if (ex.isFavorite) await unfavoriteExercise(ex.id);
      else await favoriteExercise(ex.id);
      setExercises((prev) => prev.map((e) => (e.id === ex.id ? { ...e, isFavorite: !ex.isFavorite } : e)));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function handleToggleMark(ex: Exercise) {
    const next = !ex.markedForRemoval;
    setExercises((prev) => prev.map((e) => (e.id === ex.id ? { ...e, markedForRemoval: next } : e)));
    try {
      await setExerciseMarkedForRemoval(ex.id, next);
    } catch (e) {
      setExercises((prev) => prev.map((x) => (x.id === ex.id ? { ...x, markedForRemoval: !next } : x)));
      setError((e as Error).message);
    }
  }

  async function handleDelete(ex: Exercise) {
    const ok = await confirm(t("library.confirmDeleteExercise").replace("{name}", ex.name));
    if (!ok) return;
    try {
      await deleteExercise(ex.id);
      refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function handlePhotoChange(file: File | undefined) {
    if (!file || !form) return;
    const reader = new FileReader();
    reader.onload = () => setForm({ ...form, imageUrl: reader.result as string });
    reader.readAsDataURL(file);
  }

  // Keyed off the full (unfiltered) list so a tile's cover picture stays the
  // designated exercise even while search/equipment filters are active.
  const exerciseByName = new Map(exercises.map((e) => [e.name.toLowerCase(), e]));

  const markedCount = exercises.filter((e) => e.markedForRemoval).length;
  const byMusclePrimary = new Map<string, Exercise[]>();
  for (const ex of filteredExercises) {
    if (markedOnly && !ex.markedForRemoval) continue;
    const m = primaryMuscleOf(ex);
    if (!byMusclePrimary.has(m)) byMusclePrimary.set(m, []);
    byMusclePrimary.get(m)!.push(ex);
  }
  // Primary-only on purpose — a muscle's list used to also pull in exercises
  // where it's merely a secondary target (e.g. Barbell Deadlift under Back,
  // since it also works the back even though its primary target is
  // hamstrings/glutes), which made the curated top-pick stars look wrong:
  // Deadlift would show up here unstarred looking like a sloppy miss rather
  // than correctly belonging under Glutes only. One exercise now shows under
  // exactly the one muscle it's actually for.
  function allForMuscle(m: string): Exercise[] {
    const ordered = byMusclePrimary.get(m) ?? [];
    // Admin-curated "top pick for this muscle" exercises float to the very
    // top. `ordered` already keeps favorites-first (from the server), so
    // this is a stable re-partition, not a full re-sort — relative order
    // within each half is untouched.
    const starred = ordered.filter((ex) => ex.starredMuscles.includes(m));
    const rest = ordered.filter((ex) => !ex.starredMuscles.includes(m));
    return [...starred, ...rest];
  }
  // "Stretches" is a library section of its own, not a muscle — kept out of
  // the muscle tiles grid below (and out of the shared MUSCLE_GROUPS
  // vocabulary entirely, see MuscleGroupFilterSheet's own comment) so it
  // doesn't read as "just another muscle" mixed in among chest/back/etc.
  const tiles = Array.from(byMusclePrimary.keys())
    .filter((m) => m !== "stretches")
    .sort((a, b) => a.localeCompare(b))
    .map((m) => [m, allForMuscle(m)] as const);
  const stretchesList = allForMuscle("stretches");
  const activeList = activeMuscle ? allForMuscle(activeMuscle) : [];

  return (
    <div className={`min-h-screen ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto flex flex-col gap-4 animate-gt-page`} style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <Nav />
      {/* Title row + search/filter/favorites row now stick together as one
          unit — two separate `sticky top-0` siblings would both pin to the
          same spot and overlap once both are "stuck", instead of stacking. */}
      <div className="sticky top-0 z-20 flex flex-col gap-3 px-4 pt-3 pb-2" style={{ background: "var(--color-bg)" }}>
        <div className="flex items-center gap-3">
          <BackButton variant="plain" />
          <div className="flex-1 min-w-0 text-[28px] font-semibold truncate" style={{ fontFamily: "var(--font-display)" }}>
            {t("library.title")}
          </div>
          {user?.isAdmin && (
            <button
              onClick={() => setSelectMode((v) => !v)}
              aria-label={selectMode ? "Done marking" : "Mark exercises for removal"}
              title={selectMode ? "Done marking" : "Mark exercises for removal"}
              className="w-9 h-9 shrink-0 rounded-full flex items-center justify-center"
              style={{
                background: selectMode ? "var(--neon)" : "transparent",
                color: selectMode ? "#0a0a0a" : "var(--color-text)",
                border: selectMode ? "none" : "1px solid var(--color-neutral-700)",
              }}
            >
              {selectMode ? <Check size={16} weight="bold" /> : <Tag size={16} />}
            </button>
          )}
          <button
            onClick={() => (form ? setForm(null) : setForm(emptyForm))}
            aria-label={t("library.addExercise")}
            className="w-9 h-9 shrink-0 rounded-full flex items-center justify-center"
            style={{ border: "1px solid var(--color-neutral-700)" }}
          >
            {form ? <X size={16} /> : <Plus size={16} />}
          </button>
        </div>
        {selectMode && (
          <div
            className="flex items-center gap-2.5 h-10 px-3.5 rounded-2xl animate-gt-rise"
            style={{ background: "color-mix(in oklab, var(--danger) 12%, var(--color-surface))", color: "var(--danger)" }}
          >
            <Tag size={14} weight="bold" />
            <span className="flex-1 text-[13px] font-semibold">
              Tap exercises to mark them · {markedCount} marked
            </span>
            <button onClick={() => setMarkedOnly((v) => !v)} className="text-[12px] font-semibold underline">
              {markedOnly ? "Show all" : "Show marked"}
            </button>
          </div>
        )}
        <div className="flex gap-2">
          <div className="relative flex-1 min-w-0">
            <MagnifyingGlass size={16} style={{ position: "absolute", left: 16, top: 15, color: "var(--color-neutral-500)" }} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("library.searchPlaceholder")}
              className="w-full h-[46px] pl-[42px] pr-9 rounded-full text-[15px] outline-none"
              style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-surface)", color: "var(--color-text)" }}
            />
            {query && <ClearButton onClear={() => setQuery("")} style={{ right: 14 }} />}
          </div>
          <button
            onClick={() => setEquipmentSheetOpen(true)}
            aria-label={t("library.filters")}
            className="w-[46px] h-[46px] shrink-0 rounded-full flex items-center justify-center"
            style={{ background: selectedEquipment.length ? "var(--neon)" : "var(--color-surface)", color: selectedEquipment.length ? "#0a0a0a" : "var(--color-text)" }}
          >
            <SlidersHorizontal size={19} weight="bold" />
          </button>
          <button
            onClick={toggleFavoritesOnly}
            aria-label={t("library.favoritesOnly")}
            title={t("library.favoritesOnly")}
            className="w-[46px] h-[46px] shrink-0 rounded-full flex items-center justify-center"
            style={{ background: favoritesOnly ? "var(--neon)" : "var(--color-surface)", color: favoritesOnly ? "#0a0a0a" : "var(--color-text)" }}
          >
            <Star size={19} weight={favoritesOnly ? "fill" : "bold"} />
          </button>
        </div>
      </div>

      {error && (
        <p className="text-sm px-4" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      {form && form.id === null && (
        <ExerciseFormCard form={form} setForm={setForm} saving={saving} onSave={handleSave} onCancel={() => setForm(null)} onPhotoChange={handlePhotoChange} />
      )}

      <div className="px-4 flex flex-col gap-3">
        {equipmentSheetOpen && (
          <EquipmentFilterSheet
            exercises={exercises}
            selected={selectedEquipment}
            available={availableEquipment}
            onToggle={toggleEquipment}
            onClear={clearEquipment}
            onClose={() => setEquipmentSheetOpen(false)}
            resultCount={activeMuscle ? activeList.length : filteredExercises.length}
          />
        )}

        {!activeMuscle && stretchesList.length > 0 && (
          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold" style={{ color: "var(--color-neutral-400)" }}>
              {tRaw("muscles.stretches")}
            </span>
            <button
              onClick={() => setActiveMuscle("stretches")}
              className="relative overflow-hidden rounded-[22px] h-24 animate-gt-rise active:scale-95 transition-transform duration-150"
            >
              <div className="absolute inset-0">
                {(() => {
                  const designated = MUSCLE_COVER_EXERCISE.stretches;
                  const cover =
                    (designated ? exerciseByName.get(designated.toLowerCase()) : undefined) ??
                    stretchesList.find((e) => e.imageUrl) ??
                    stretchesList.find((e) => e.demoImageUrl) ??
                    stretchesList[0];
                  return <EntityImage name={cover.name} imageUrl={cover.imageUrl} thumbPath={cover.thumbPath} demoImageUrl={cover.demoImageUrl} />;
                })()}
              </div>
              <span
                className="absolute inset-0 p-3.5 flex items-end justify-between gap-1.5"
                style={{ background: "linear-gradient(to top, var(--color-bg), transparent)", paddingTop: 28 }}
              >
                <span className="text-base font-semibold capitalize" style={{ color: "var(--color-text)" }}>
                  {tRaw("muscles.stretches")}
                </span>
                <span
                  className="min-w-[26px] h-[26px] px-2 rounded-full text-xs font-bold flex items-center justify-center"
                  style={{ background: "var(--neon)", color: "#0a0a0a" }}
                >
                  {stretchesList.length}
                </span>
              </span>
            </button>
          </div>
        )}

        {!activeMuscle && tiles.length > 0 && stretchesList.length > 0 && (
          <span className="text-sm font-semibold" style={{ color: "var(--color-neutral-400)" }}>
            {t("library.byMuscle")}
          </span>
        )}

        {!activeMuscle ? (
          tiles.length > 0 ? (
            <div className="grid grid-cols-2 gap-2">
              {tiles.map(([muscle, list], i) => {
                // A real photo makes the tile feel like the exercise cards
                // instead of an empty placeholder — prefer the hand-picked
                // representative lift for this muscle, falling back to
                // whichever exercise in the group actually has a picture.
                const designated = MUSCLE_COVER_EXERCISE[muscle];
                const cover =
                  (designated ? exerciseByName.get(designated.toLowerCase()) : undefined) ??
                  list.find((e) => e.imageUrl) ??
                  list.find((e) => e.demoImageUrl) ??
                  list[0];
                return (
                  <button
                    key={muscle}
                    onClick={() => setActiveMuscle(muscle)}
                    className="relative overflow-hidden rounded-[22px] animate-gt-rise active:scale-95 transition-transform duration-150"
                    style={{ aspectRatio: "1", animationDelay: `${i * 30}ms` }}
                  >
                    <div className="absolute inset-0">
                      <EntityImage name={cover.name} imageUrl={cover.imageUrl} thumbPath={cover.thumbPath} demoImageUrl={cover.demoImageUrl} />
                    </div>
                    <span
                      className="absolute inset-x-0 bottom-0 p-3 flex items-end justify-between gap-1.5"
                      style={{ background: "linear-gradient(to top, var(--color-bg), transparent)", paddingTop: 28 }}
                    >
                      <span className="text-base font-semibold capitalize" style={{ color: "var(--color-text)" }}>
                        {tRaw(`muscles.${muscle}`)}
                      </span>
                      <span
                        className="min-w-[26px] h-[26px] px-2 rounded-full text-xs font-bold flex items-center justify-center"
                        style={{ background: "var(--neon)", color: "#0a0a0a" }}
                      >
                        {list.length}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <EmptyState icon={Barbell} title={t("library.noExercisesFound")} message={t("library.noExercisesFoundDesc")} />
          )
        ) : (
          <>
            <button
              onClick={() => setActiveMuscle(null)}
              className="flex items-center gap-1.5 text-left animate-gt-slide-r active:scale-[0.98] transition-transform duration-150"
            >
              <ArrowLeft size={15} style={{ color: "var(--color-neutral-500)" }} />
              <span className="text-lg font-semibold capitalize">{tRaw(`muscles.${activeMuscle}`)}</span>
              <span className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
                · {activeList.length} {t("library.exercisesWord")}
              </span>
            </button>
            <div key={activeMuscle} className="grid grid-cols-2 gap-2">
              {activeList.map((ex, i) => {
                // The gold star here means two different things depending on
                // context: a real personal favorite (always gold, everywhere
                // the exercise appears) OR this muscle's admin-curated top
                // pick (gold ONLY while viewing that muscle's tab). Without
                // the second half scoped to `activeMuscle`, an exercise that's
                // only the pick for its primary muscle (e.g. Deadlift for
                // glutes) kept showing gold under every muscle it merely
                // works secondarily (back, hamstrings, ...), which read as
                // "wrong exercise starred for this muscle".
                const isTopPickHere = ex.starredMuscles.includes(activeMuscle);
                const showGold = ex.isFavorite || isTopPickHere;
                return (
                <Fragment key={ex.id}>
                  <div
                    onClick={() => {
                      if (selectMode) return handleToggleMark(ex);
                      saveReturnScroll();
                      navigate(`/exercise/${ex.id}`);
                    }}
                    className={`relative rounded-2xl p-2.5 flex flex-col gap-2 min-w-0 cursor-pointer active:scale-95 transition-transform duration-150${
                      isReturningRef.current ? "" : " animate-gt-rise"
                    }`}
                    style={{
                      background: "var(--color-surface)",
                      animationDelay: isReturningRef.current ? undefined : `${Math.min(i, 12) * 25}ms`,
                      outline: ex.markedForRemoval ? "2px solid var(--danger)" : undefined,
                      outlineOffset: ex.markedForRemoval ? -2 : undefined,
                    }}
                  >
                    <div className="relative w-full aspect-square mb-0 rounded-xl overflow-hidden">
                      <EntityImage name={ex.name} imageUrl={ex.imageUrl} thumbPath={ex.thumbPath} demoImageUrl={ex.demoImageUrl} />
                      {ex.markedForRemoval && (
                        <span
                          className="absolute inset-0 flex items-center justify-center"
                          style={{ background: "rgba(0,0,0,0.45)" }}
                        >
                          <span className="w-9 h-9 rounded-full flex items-center justify-center" style={{ background: "var(--danger)" }}>
                            <Tag size={18} weight="fill" color="#fff" />
                          </span>
                        </span>
                      )}
                      {!selectMode && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleFavorite(ex);
                        }}
                        aria-label={ex.isFavorite ? t("library.unfavorite") : t("library.favorite")}
                        className="absolute top-1.5 left-1.5 w-6 h-6 rounded-full flex items-center justify-center"
                        style={{ background: "rgba(10,10,10,0.55)" }}
                      >
                        <Star size={14} weight={showGold ? "fill" : "regular"} color={showGold ? "#facc15" : "#fff"} />
                      </button>
                      )}
                      {!selectMode && canManage(ex) && (
                      <div className="absolute top-1.5 right-1.5">
                        <DropdownMenu
                          items={[
                            {
                              label: t("library.edit"),
                              icon: <PencilSimple size={16} />,
                              onSelect: () =>
                                setForm({
                                  id: ex.id,
                                  name: ex.name,
                                  category: ex.category,
                                  muscleGroup: ex.muscleGroups[0] ?? MUSCLE_GROUPS[0],
                                  equipment: ex.equipment ?? EQUIPMENT_OPTIONS[0],
                                  isTimed: ex.isTimed,
                                  imageUrl: ex.imageUrl,
                                }),
                            },
                            { label: t("library.delete"), icon: <Trash size={16} />, onSelect: () => handleDelete(ex), danger: true },
                          ]}
                        />
                      </div>
                      )}
                    </div>
                    <div className="text-[15px] font-medium leading-tight">{ex.name}</div>
                    <div className="text-[11px] capitalize" style={{ color: "var(--color-neutral-500)" }}>
                      {ex.category === "compound" ? t("library.compound") : ex.category === "accessory" ? t("library.accessory") : ex.category} · {tRaw(`equipment.${ex.equipment}`)}
                      {ex.isTimed ? ` · ${t("library.timed")}` : ""}
                    </div>
                  </div>
                  {form && form.id === ex.id && (
                    <div className="col-span-2">
                      <ExerciseFormCard form={form} setForm={setForm} saving={saving} onSave={handleSave} onCancel={() => setForm(null)} onPhotoChange={handlePhotoChange} />
                    </div>
                  )}
                </Fragment>
                );
              })}
            </div>
          </>
        )}
      </div>
      {dialog}
    </div>
  );
}
