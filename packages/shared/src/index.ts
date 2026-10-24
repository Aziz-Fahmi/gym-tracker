// Shared types used by both apps/web and apps/server.
// These mirror the Prisma models (with JSON-string fields decoded for app use).

export type Unit = "kg" | "lbs";

export interface User {
  id: string;
  email: string;
  unit: Unit;
  createdAt: string;
}

export type ExerciseCategory = "compound" | "accessory";

export interface Exercise {
  id: string;
  name: string;
  category: ExerciseCategory;
  muscleGroups: string[]; // primary AND secondary tags merged
  primaryMuscleGroups?: string[] | null; // same vocabulary, PRIMARY target only — used by muscle-recovery soreness
  equipment: string | null;
  isTimed: boolean; // true for hold-for-time moves like Plank — logged as seconds, not reps
  imageUrl: string | null; // your own uploaded photo — takes priority over demoImageUrl
  externalId: string | null; // ExerciseDB (RapidAPI) id, set by `npm run sync:exercise-media`
  demoImageUrl: string | null; // ExerciseDB demo image/gif, used when imageUrl isn't set
  lastSynced: string | null;
  isCustom: boolean;
  createdById: string | null;

  // ---- hasaneyldrm/exercises-dataset import (`npm run setup:exercises`) ----
  gymvisualId: string | null;
  mediaSource: string | null; // "gymvisual" | "exercisedb" | null
  mediaLicense: string | null; // attribution string, see ATTRIBUTION.md
  gifPath: string | null; // "/api/media/exercises/videos/0283-soIB2rj.gif" — served locally, never hotlinked
  thumbPath: string | null; // "/api/media/exercises/images/0283-soIB2rj.jpg"
  primaryMuscles: string[] | null;
  secondaryMuscles: string[] | null;
  instructions: Record<string, string> | null; // keyed by language code, e.g. { en, fr, es } — not every language has a translation
  instructionSteps: Record<string, string[]> | null;
  isFavorite: boolean; // per-user — see ExerciseFavorite; always sorted first in library/search lists
  starredMuscles: string[]; // admin-curated "top pick for this muscle" tags — see schema.prisma comment
  markedForRemoval: boolean; // admin's "get rid of this" tag from the library-cleanup multi-select, see schema.prisma comment
}

export interface Activity {
  id: string;
  name: string;
  imageUrl: string | null;
  // Full photo gallery (data URLs) — `imageUrl` above is always kept in sync
  // as `imageUrls[0]`, since every other consumer (list icons, pickers) only
  // ever needs a single cover image, not the whole gallery.
  imageUrls: string[] | null;
  isCustom: boolean;
  createdById: string | null;
}

export interface TrainingMax {
  id: string;
  userId: string;
  exerciseId: string;
  value: number;
  effectiveDate: string;
  note: string | null;
}

export type ProgramType = "531" | "custom";

export interface Program {
  id: string;
  userId: string;
  name: string;
  type: ProgramType;
  description: string | null;
  createdAt: string;
  isFavorite: boolean;
}

export interface ProgramWeek {
  id: string;
  programId: string;
  weekNumber: number;
  isDeload: boolean;
  label: string | null;
}

export interface ProgramDay {
  id: string;
  weekId: string;
  dayNumber: number;
  label: string | null;
}

export interface ProgramExerciseSlot {
  id: string;
  dayId: string;
  orderIndex: number;
  exerciseId: string | null;
}

export interface ProgramSet {
  id: string;
  slotId: string;
  setNumber: number;
  percentOfTM: number | null;
  targetReps: number | null;
  isAmrap: boolean;
  fixedWeight: number | null;
  exerciseId: string | null;
}

export type SessionStatus = "in_progress" | "completed";

export interface WorkoutSession {
  id: string;
  userId: string;
  programId: string | null;
  programDayId: string | null;
  date: string;
  status: SessionStatus;
  notes: string | null;
  finishedAt: string | null;
  mediaUrl: string | null; // optional photo/video from the finish-workout prompt, stored as a data URL
  mediaType: "image" | "video" | null;
}

export interface WorkoutExerciseEntry {
  id: string;
  sessionId: string;
  exerciseId: string;
  orderIndex: number;
  injuryFlag: boolean;
  notes: string | null;
}

export interface SetLog {
  id: string;
  entryId: string;
  setNumber: number;
  weight: number;
  reps: number;
  rpe: number | null;
  rir: number | null;
  isWarmup: boolean;
  isAmrap: boolean;
  isDone: boolean;
  completedAt: string;
}

export interface BodyMetricLog {
  id: string;
  userId: string;
  date: string;
  weight: number | null;
  bodyFatPct: number | null;
  measurements: Record<string, number> | null;
  imageUrl: string | null; // optional progress photo for this entry, stored as a data URL
}

export * from "./powerSplit";
