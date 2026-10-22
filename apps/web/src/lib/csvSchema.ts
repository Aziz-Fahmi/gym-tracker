// Single source of truth for every CSV surface on the Import/Export page —
// the export column picker, the blank templates, the Required/Optional doc
// tables, and the import parser all read from this so they can't drift apart.
//
// `required` means "required in order to re-import this file later", not
// "required by the app" — you're always free to drop a column when exporting
// for your own analysis, you just won't be able to re-import that file as-is.

export interface ColumnDef {
  key: string;
  label: string;
  required: boolean;
  hint: string;
}

export type DatasetKey = "workouts" | "bodyweight" | "activities" | "routines";

export interface DatasetDef {
  key: DatasetKey;
  label: string;
  filename: string;
  description: string;
  columns: ColumnDef[];
}

export const WORKOUTS_COLUMNS: ColumnDef[] = [
  {
    key: "sessionId",
    label: "Session ID",
    required: true,
    hint: "Any unique text or number. Use the exact same value for every set logged in the same workout.",
  },
  { key: "sessionName", label: "Session name", required: false, hint: "Shown as the workout's title. Leave blank to use the default." },
  {
    key: "sessionDate",
    label: "Session date",
    required: true,
    hint: "ISO date or date-time, e.g. 2026-01-15 or 2026-01-15T10:00:00.000Z.",
  },
  { key: "sessionStatus", label: "Session status", required: true, hint: '"completed" or "in_progress".' },
  { key: "sessionFinishedAt", label: "Session finished at", required: false, hint: "ISO date-time. Leave blank if not completed." },
  {
    key: "exerciseName",
    label: "Exercise name",
    required: true,
    hint: "Matched by name (case-insensitive) against your exercise library; created automatically if it doesn't exist yet.",
  },
  { key: "exerciseCategory", label: "Exercise category", required: false, hint: '"compound" or "accessory" (defaults to accessory).' },
  {
    key: "exerciseMuscleGroup",
    label: "Exercise muscle group",
    required: false,
    hint: "One of chest, back, shoulders, biceps, triceps, quads, hamstrings, glutes, calves, core, forearms, traps. Only used the first time this exercise is created, ignored if it already exists in your library.",
  },
  { key: "exerciseEquipment", label: "Exercise equipment", required: false, hint: "Free text, e.g. Barbell, Dumbbell." },
  { key: "exerciseIsTimed", label: "Exercise is timed", required: false, hint: '"1" for hold-for-time moves like Plank, otherwise "0".' },
  { key: "setNumber", label: "Set number", required: true, hint: "1, 2, 3…, order of the set within this exercise." },
  { key: "weightKg", label: "Weight (kg)", required: true, hint: "Always kilograms in the file, regardless of your display unit." },
  { key: "reps", label: "Reps", required: true, hint: "Whole number of reps performed." },
  { key: "isWarmup", label: "Is warm-up", required: false, hint: '"1" or "0".' },
  { key: "isAmrap", label: "Is AMRAP", required: false, hint: '"1" or "0".' },
  { key: "rpe", label: "RPE", required: false, hint: "Optional 1-10 effort rating." },
  { key: "rir", label: "RIR", required: false, hint: "Optional reps-in-reserve count." },
  {
    key: "entryNotes",
    label: "Notes",
    required: false,
    hint: "The exercise note from the live workout (e.g. form cues). Same for every set of this exercise in this session.",
  },
];

export const BODYWEIGHT_COLUMNS: ColumnDef[] = [
  { key: "date", label: "Date", required: true, hint: "ISO date, e.g. 2026-01-15." },
  { key: "weightKg", label: "Weight (kg)", required: true, hint: "Always kilograms in the file, regardless of your display unit." },
  { key: "bodyFatPct", label: "Body fat %", required: false, hint: "Optional, e.g. 18.5." },
];

export const ACTIVITIES_COLUMNS: ColumnDef[] = [
  { key: "id", label: "ID", required: false, hint: "Reference only, ignored on import, safe to leave blank." },
  {
    key: "sessionId",
    label: "Session ID",
    required: false,
    hint: "Only fill this in if the activity happened as part of a workout in the same import. Use the matching workouts.csv Session ID. Leave blank for a standalone activity.",
  },
  {
    key: "activityName",
    label: "Activity name",
    required: true,
    hint: "Matched by name (case-insensitive) against your activities list; created automatically if it doesn't exist yet.",
  },
  { key: "date", label: "Date", required: true, hint: "ISO date or date-time." },
  { key: "status", label: "Status", required: true, hint: '"completed" or "in_progress".' },
  { key: "durationSec", label: "Duration (seconds)", required: false, hint: "Optional, e.g. 1800 for 30 minutes." },
  { key: "distanceKm", label: "Distance (km)", required: false, hint: "Always kilometers in the file, regardless of your display unit." },
  { key: "notes", label: "Notes", required: false, hint: "Free text." },
];

export const ROUTINES_COLUMNS: ColumnDef[] = [
  {
    key: "routineName",
    label: "Routine name",
    required: true,
    hint: "Use the exact same value for every row belonging to the same routine. Must be unique: you can't reuse an existing routine's name.",
  },
  { key: "routineDescription", label: "Routine description", required: false, hint: "Free text, shown once per routine." },
  {
    key: "dayLabel",
    label: "Day label",
    required: true,
    hint: 'e.g. "Day 1" or "Push Day". Use the same value for every exercise on the same day.',
  },
  {
    key: "exerciseName",
    label: "Exercise name",
    required: true,
    hint: "Matched by name (case-insensitive) against your exercise library; created automatically if it doesn't exist yet.",
  },
  { key: "exerciseCategory", label: "Exercise category", required: false, hint: '"compound" or "accessory" (defaults to accessory).' },
  {
    key: "exerciseMuscleGroup",
    label: "Exercise muscle group",
    required: false,
    hint: "One of chest, back, shoulders, biceps, triceps, quads, hamstrings, glutes, calves, core, forearms, traps. Only used the first time this exercise is created, ignored if it already exists in your library.",
  },
  { key: "exerciseEquipment", label: "Exercise equipment", required: false, hint: "Free text, e.g. Barbell, Dumbbell." },
  {
    key: "setNumber",
    label: "Set number",
    required: true,
    hint: 'One row per set: 1, 2, 3… in order. A 5-set exercise needs 5 rows, all with the same exercise name.',
  },
  {
    key: "targetReps",
    label: "Target reps",
    required: true,
    hint: "Whole number of reps for this specific set. Sets in the same exercise can target different reps (e.g. a pyramid).",
  },
  {
    key: "fixedWeightKg",
    label: "Fixed weight (kg)",
    required: false,
    hint: "Optional fixed weight in kilograms for this specific set. Leave blank to pick a weight while training instead.",
  },
  { key: "isWarmup", label: "Is warm-up", required: false, hint: '"1" or "0".' },
  { key: "isAmrap", label: "Is AMRAP", required: false, hint: '"1" or "0".' },
  { key: "targetRpe", label: "Target RPE", required: false, hint: "Optional planned effort rating, 1-10." },
  { key: "targetRir", label: "Target RIR", required: false, hint: "Optional planned reps-in-reserve target." },
  {
    key: "exerciseNotes",
    label: "Notes",
    required: false,
    hint: "Planned note for this exercise, e.g. \"pause 1s at bottom\". Same for every set of this exercise on this day.",
  },
];

export const DATASETS: DatasetDef[] = [
  {
    key: "workouts",
    label: "Workouts",
    filename: "workouts.csv",
    description: "One row per logged set.",
    columns: WORKOUTS_COLUMNS,
  },
  {
    key: "bodyweight",
    label: "Bodyweight",
    filename: "bodyweight.csv",
    description: "One row per bodyweight/body-fat entry.",
    columns: BODYWEIGHT_COLUMNS,
  },
  {
    key: "activities",
    label: "Activities",
    filename: "activities.csv",
    description: "One row per cardio activity log, standalone or attached to a workout.",
    columns: ACTIVITIES_COLUMNS,
  },
  {
    key: "routines",
    label: "Routines",
    filename: "routines.csv",
    description: "One row per exercise in a custom routine. 5/3/1 programs aren't included, since their %TM sets don't fit this fixed sets/reps shape.",
    columns: ROUTINES_COLUMNS,
  },
];

export function requiredKeys(columns: ColumnDef[]): string[] {
  return columns.filter((c) => c.required).map((c) => c.key);
}
