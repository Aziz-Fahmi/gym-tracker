import type { Exercise } from "@gym-tracker/shared";

// Picked by hand so a muscle group's filter tile always shows a familiar,
// representative lift rather than whatever happened to have a picture first.
// Same list as ExerciseLibraryPage's own muscle-tile overview, kept here too
// so other muscle-group pickers (the exercise picker's filter sheet) can
// reuse the same recognizable covers without importing a whole page.
export const MUSCLE_COVER_EXERCISE: Record<string, string> = {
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

export function getMuscleCoverExercise(muscle: string, exercises: Exercise[]): Exercise | undefined {
  const designated = MUSCLE_COVER_EXERCISE[muscle];
  const byName = designated ? exercises.find((e) => e.name.toLowerCase() === designated.toLowerCase()) : undefined;
  if (byName) return byName;
  const inGroup = exercises.filter((e) => e.muscleGroups[0] === muscle);
  return inGroup.find((e) => e.imageUrl) ?? inGroup.find((e) => e.demoImageUrl) ?? inGroup[0];
}

// Same idea for the equipment filter — no dedicated equipment artwork exists,
// so a representative exercise using that equipment stands in, rendered in
// grayscale (see EquipmentFilterSheet) so it reads as an icon/category tile
// rather than competing with the muscle tiles' full-color photos.
export function getEquipmentCoverExercise(equipment: string, exercises: Exercise[]): Exercise | undefined {
  const inGroup = exercises.filter((e) => e.equipment === equipment);
  return inGroup.find((e) => e.imageUrl) ?? inGroup.find((e) => e.demoImageUrl) ?? inGroup[0];
}
