import type { Exercise } from "@gym-tracker/shared";
import { BlockWeekInput, createBlockProgram, createTrainingMax, CustomRoutineDay, getExercises, getPrograms } from "../api";
import { toStoredWeight, WeightUnit } from "./units";
import { matchesEquipment, pickExercise } from "./generateProgram";
import { MuscleTag } from "./useMuscleRecovery";

export type BlockPresetId = "block8" | "block12" | "block16";

export interface BlockPreset {
  id: BlockPresetId;
  label: string;
  weeks: number;
  mesocycles: number;
  description: string;
}

// Fixed presets only (no custom mesocycle/week-count form) — same reasoning
// as "From a routine"'s info popover: fast to build, fast to use, no
// empty-form paralysis. All three run the identical 5/3/1-style 4-week wave
// (5s / 3s / 1+ / deload), just repeated more times.
export const BLOCK_PRESETS: BlockPreset[] = [
  {
    id: "block8",
    label: "8-Week Strength Block",
    weeks: 8,
    mesocycles: 2,
    description: "2 mesocycles of the classic 5/3/1 wave (5s / 3s / 1+ / deload), training max bumped once between them.",
  },
  {
    id: "block12",
    label: "12-Week Strength Block",
    weeks: 12,
    mesocycles: 3,
    description: "3 mesocycles — the standard length for a full strength block.",
  },
  {
    id: "block16",
    label: "16-Week Strength Block",
    weeks: 16,
    mesocycles: 4,
    description: "4 mesocycles for a longer build, e.g. ahead of a meet or a max-out test.",
  },
];

export interface MainLiftInputs {
  squat: number;
  bench: number;
  deadlift: number;
  ohp: number;
}

interface MainLiftDef {
  key: keyof MainLiftInputs;
  label: string;
  patterns: RegExp[];
  isUpper: boolean; // decides the training-max bump size between mesocycles
}

export const MAIN_LIFTS: MainLiftDef[] = [
  { key: "squat", label: "Squat", patterns: [/^back squat$/i, /^squat$/i, /\bsquat\b/i], isUpper: false },
  { key: "bench", label: "Bench Press", patterns: [/^bench press$/i, /\bbench press\b/i], isUpper: true },
  { key: "deadlift", label: "Deadlift", patterns: [/^deadlift$/i, /\bdeadlift\b/i], isUpper: false },
  {
    key: "ohp",
    label: "Overhead Press",
    patterns: [/^overhead press$/i, /^military press$/i, /\boverhead press\b/i, /\bmilitary press\b/i, /\bshoulder press\b/i],
    isUpper: true,
  },
];

const UPPER_BUMP_KG = 2.5;
const LOWER_BUMP_KG = 5;

// Complementary muscles for each main-lift day's accessory work — the main
// lift alone is a single-exercise session (what the first version of this
// shipped as, and why it felt so thin). Same recovery-ranking idea as
// generateProgram.ts, just a fixed target list instead of recovery data,
// since a block's whole point is a stable day template across every week.
const ACCESSORY_MUSCLES: Record<keyof MainLiftInputs, MuscleTag[]> = {
  squat: ["quads", "hamstrings", "core"],
  bench: ["chest", "triceps", "shoulders"],
  deadlift: ["back", "hamstrings", "glutes"],
  ohp: ["shoulders", "triceps", "biceps"],
};
const ACCESSORY_SETS = 3;
const ACCESSORY_REPS = 10;

interface WeekSetScheme {
  percent: number;
  reps: number;
  isWarmup?: boolean;
  isAmrap?: boolean;
}
interface WeekScheme {
  label: string;
  isDeload: boolean;
  sets: WeekSetScheme[];
}

const WEEK_SCHEMES: WeekScheme[] = [
  {
    label: "5s week",
    isDeload: false,
    sets: [
      { percent: 0.4, reps: 5, isWarmup: true },
      { percent: 0.5, reps: 5, isWarmup: true },
      { percent: 0.6, reps: 3, isWarmup: true },
      { percent: 0.65, reps: 5 },
      { percent: 0.75, reps: 5 },
      { percent: 0.85, reps: 5, isAmrap: true },
    ],
  },
  {
    label: "3s week",
    isDeload: false,
    sets: [
      { percent: 0.4, reps: 5, isWarmup: true },
      { percent: 0.5, reps: 5, isWarmup: true },
      { percent: 0.6, reps: 3, isWarmup: true },
      { percent: 0.7, reps: 3 },
      { percent: 0.8, reps: 3 },
      { percent: 0.9, reps: 3, isAmrap: true },
    ],
  },
  {
    label: "1+ week",
    isDeload: false,
    sets: [
      { percent: 0.4, reps: 5, isWarmup: true },
      { percent: 0.5, reps: 5, isWarmup: true },
      { percent: 0.6, reps: 3, isWarmup: true },
      { percent: 0.75, reps: 5 },
      { percent: 0.85, reps: 3 },
      { percent: 0.95, reps: 1, isAmrap: true },
    ],
  },
  {
    label: "Deload",
    isDeload: true,
    sets: [
      { percent: 0.4, reps: 5 },
      { percent: 0.5, reps: 5 },
      { percent: 0.6, reps: 5 },
    ],
  },
];

function findMainLiftExercise(pool: Exercise[], def: MainLiftDef): Exercise | null {
  for (const pattern of def.patterns) {
    const match = pool.find((e) => pattern.test(e.name));
    if (match) return match;
  }
  return null;
}

// Rounds to the nearest 2.5kg plate increment — working in canonical kg
// throughout regardless of the user's display unit (same convention as
// every other weight field in the app).
function roundToPlate(kg: number): number {
  return Math.round(kg / 2.5) * 2.5;
}

async function buildUniqueName(weeks: number): Promise<string> {
  const base = `${weeks}-Week Strength Block`;
  let existingNames: Set<string>;
  try {
    existingNames = new Set((await getPrograms()).map((p) => p.name.toLowerCase()));
  } catch {
    return base; // if the lookup fails, just try the base name, the server still guards against exact dupes
  }
  if (!existingNames.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base} (${n})`;
    if (!existingNames.has(candidate.toLowerCase())) return candidate;
  }
}

// Generates a full multi-mesocycle %TM strength block (premium "Block
// Builder") and saves it as a type:"531" program via POST /programs/block.
// Each mesocycle's working weights are baked in as `fixedWeight` at
// generation time rather than left as `percentOfTM` — a block plans a
// *different* training max for the same lift in each later mesocycle, which
// dynamic same-exercise %TM resolution (GET /programs/days/:id/resolved)
// can't represent: it always resolves against whatever the *current* TM is,
// so every mesocycle would drift to match the latest one as soon as it's
// recorded. Baking in the numbers now keeps every week's weights correct
// regardless of when it's actually trained.
export async function generateBlock(preset: BlockPreset, liftInputs: MainLiftInputs, weightUnit: WeightUnit) {
  const allExercises = await getExercises();
  const lifts = MAIN_LIFTS.map((def) => {
    const exercise = findMainLiftExercise(allExercises, def);
    if (!exercise) throw new Error(`Couldn't find a "${def.label}" exercise in your library — add one first.`);
    return { def, exercise, tmKg: toStoredWeight(liftInputs[def.key], weightUnit) };
  });

  // Record today's training max for each lift for history/PR context —
  // independent of the program's own fixedWeight sets (see function comment).
  await Promise.all(
    lifts.map((lift) => createTrainingMax({ exerciseId: lift.exercise.id, value: lift.tmKg, note: `${preset.label} start` }).catch(() => {}))
  );

  // Pick each day's accessory work once, up front — reused unchanged across
  // every week in the block (only the main lift's %TM sets change week to
  // week; a 4-lift-only block is just one exercise per session).
  const accessoryPool = allExercises.filter((e) => matchesEquipment(e, "gym") && !lifts.some((l) => l.exercise.id === e.id));
  const accessoriesByLift = new Map<string, Exercise[]>();
  for (const lift of lifts) {
    const usedIds = new Set<string>();
    const picked: Exercise[] = [];
    for (const muscle of ACCESSORY_MUSCLES[lift.def.key]) {
      const ex = pickExercise(accessoryPool, muscle, usedIds, false);
      if (ex) {
        usedIds.add(ex.id);
        picked.push(ex);
      }
    }
    accessoriesByLift.set(lift.def.key, picked);
  }

  const weeks: BlockWeekInput[] = [];
  for (let cycle = 0; cycle < preset.mesocycles; cycle++) {
    for (let w = 0; w < WEEK_SCHEMES.length; w++) {
      const scheme = WEEK_SCHEMES[w];
      const days: CustomRoutineDay[] = lifts.map((lift) => ({
        label: lift.def.label,
        exercises: [
          {
            exerciseId: lift.exercise.id,
            sets: scheme.sets.map((s) => ({
              targetReps: s.reps,
              fixedWeight: roundToPlate(lift.tmKg * s.percent),
              isWarmup: s.isWarmup ?? false,
              isAmrap: s.isAmrap ?? false,
            })),
          },
          ...(accessoriesByLift.get(lift.def.key) ?? []).map((ex) => ({
            exerciseId: ex.id,
            sets: Array.from({ length: ACCESSORY_SETS }, () => ({ targetReps: ACCESSORY_REPS })),
          })),
        ],
      }));
      weeks.push({ weekNumber: cycle * WEEK_SCHEMES.length + w + 1, isDeload: scheme.isDeload, label: scheme.label, days });
    }
    // Bump every lift's planned training max for the next mesocycle.
    for (const lift of lifts) lift.tmKg += lift.def.isUpper ? UPPER_BUMP_KG : LOWER_BUMP_KG;
  }

  const name = await buildUniqueName(preset.weeks);
  return createBlockProgram({ name, description: preset.description, weeks });
}
