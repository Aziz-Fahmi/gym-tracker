import { useMemo, useState } from "react";
import type { Exercise } from "@gym-tracker/shared";

export function useExerciseFilters(
  exercises: Exercise[],
  initial?: { muscleGroups?: string[]; equipment?: string[]; favoritesOnly?: boolean }
) {
  const [selectedMuscleGroups, setSelectedMuscleGroups] = useState<string[]>(initial?.muscleGroups ?? []);
  const [selectedEquipment, setSelectedEquipment] = useState<string[]>(initial?.equipment ?? []);
  const [favoritesOnly, setFavoritesOnly] = useState(initial?.favoritesOnly ?? false);

  function toggleMuscleGroup(mg: string) {
    setSelectedMuscleGroups((prev) => (prev.includes(mg) ? prev.filter((m) => m !== mg) : [...prev, mg]));
  }

  function toggleEquipment(eq: string) {
    setSelectedEquipment((prev) => (prev.includes(eq) ? prev.filter((e) => e !== eq) : [...prev, eq]));
  }

  // Each filter's available options are computed from the *other* filter's
  // current selection, so picking an equipment narrows which categories still
  // have matches (and vice versa) — the two stay in sync.
  const availableMuscleGroups = useMemo(() => {
    const byEquipment =
      selectedEquipment.length > 0
        ? exercises.filter((e) => e.equipment && selectedEquipment.includes(e.equipment))
        : exercises;
    return new Set(byEquipment.flatMap((e) => e.muscleGroups));
  }, [exercises, selectedEquipment]);

  const availableEquipment = useMemo(() => {
    const byMuscle =
      selectedMuscleGroups.length > 0
        ? exercises.filter((e) => e.muscleGroups.some((mg) => selectedMuscleGroups.includes(mg)))
        : exercises;
    return new Set(byMuscle.map((e) => e.equipment).filter((e): e is string => !!e));
  }, [exercises, selectedMuscleGroups]);

  const filteredExercises = useMemo(() => {
    const matched = exercises.filter(
      (e) =>
        (selectedMuscleGroups.length === 0 || e.muscleGroups.some((mg) => selectedMuscleGroups.includes(mg))) &&
        (selectedEquipment.length === 0 || (e.equipment && selectedEquipment.includes(e.equipment))) &&
        // "Favorites only" means either you personally starred it, or it's
        // an admin-curated top pick for some muscle — not just a personal
        // favorite, since most people will never have favorited anything of
        // their own on day one and the button shouldn't just show nothing.
        (!favoritesOnly || e.isFavorite || e.starredMuscles.length > 0)
    );
    // No muscle selected — nothing to rank "primary for" relative to, so
    // leave the server's order (favorites-first, then alphabetical) as-is.
    if (selectedMuscleGroups.length === 0) return matched;
    // With one or more muscles selected (e.g. picking an exercise to add to
    // a "Back" slot), this used to just be the unordered filter result — no
    // concept of primary-vs-secondary at all, unlike the Exercise Library
    // page. A curated top pick for any selected muscle leads, then anything
    // whose primary muscle is a selected one, then secondary-only matches.
    // `Array.prototype.sort` is a stable sort, so ties keep their original
    // (favorites-first) relative order within each tier.
    function tier(e: (typeof matched)[number]): number {
      if (e.starredMuscles.some((m) => selectedMuscleGroups.includes(m))) return 0;
      if (e.muscleGroups[0] && selectedMuscleGroups.includes(e.muscleGroups[0])) return 1;
      return 2;
    }
    return [...matched].sort((a, b) => tier(a) - tier(b));
  }, [exercises, selectedMuscleGroups, selectedEquipment, favoritesOnly]);

  return {
    selectedMuscleGroups,
    selectedEquipment,
    favoritesOnly,
    toggleMuscleGroup,
    toggleEquipment,
    toggleFavoritesOnly: () => setFavoritesOnly((v) => !v),
    clearMuscleGroups: () => setSelectedMuscleGroups([]),
    clearEquipment: () => setSelectedEquipment([]),
    availableMuscleGroups,
    availableEquipment,
    filteredExercises,
  };
}
