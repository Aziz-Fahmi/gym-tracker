-- AlterTable
-- Reverting 20261014010000: the "top 10 per muscle" curation turned out to
-- need per-muscle context at display time (an exercise that's the top pick
-- for one muscle still shows up under other muscles it secondarily works —
-- the star needs to reflect "top pick for the muscle you're viewing", not a
-- blanket per-user favorite), so it's driven directly off Exercise.starredMuscles
-- at render time instead of seeded ExerciseFavorite rows. See ExerciseLibraryPage.tsx.
ALTER TABLE "ExerciseFavorite" DROP COLUMN "isDefault";
