import type { Exercise } from "@gym-tracker/shared";
import { createCustomProgram, CustomRoutineDay, getExercises, getPrograms, listSessions, ProgramDetail } from "../api";
import { computeMuscleInfo, GRANULAR, MuscleTag } from "./useMuscleRecovery";

export type GenerateGoal = "muscle" | "power" | "lose_weight";
export type GenerateEquipment = "gym" | "bodyweight" | "dumbbells";
export type GenerateSessionLength = "short" | "medium" | "long";
export type GenerateFocus = "balanced" | "upper" | "lower" | "push" | "pull";

export interface GenerateOptions {
  goal: GenerateGoal;
  daysPerWeek: number; // 2-6
  musclesPerDay: number; // 2-6
  equipment: GenerateEquipment;
  sessionLength: GenerateSessionLength;
  focus: GenerateFocus;
  // Beginner tier asks for this: adds a short form/tempo cue to every
  // exercise's notes field instead of leaving a new user to guess. Same
  // generation algorithm either way, this only changes what gets written
  // into `notes`.
  beginnerNotes: boolean;
}

const SET_SCHEME: Record<GenerateGoal, { sets: number; reps: number }> = {
  muscle: { sets: 3, reps: 10 },
  power: { sets: 4, reps: 5 },
  lose_weight: { sets: 3, reps: 15 },
};

const GOAL_LABEL: Record<GenerateGoal, string> = {
  muscle: "Muscle",
  power: "Strength",
  lose_weight: "Fat Loss",
};

const EXERCISES_PER_DAY: Record<GenerateSessionLength, number> = {
  short: 4,
  medium: 6,
  long: 8,
};

const PUSH: MuscleTag[] = ["chest", "shoulders", "triceps"];
const PULL: MuscleTag[] = ["back", "biceps", "traps"];
const LEGS: MuscleTag[] = ["quads", "hamstrings", "glutes", "calves"];
const UPPER: MuscleTag[] = ["chest", "back", "shoulders", "biceps", "triceps"];
const LOWER: MuscleTag[] = ["quads", "hamstrings", "glutes", "core"];

const DAY_LETTERS = ["A", "B", "C", "D", "E", "F"];

// Upper-body tags first, then lower-body — used purely to order a day's
// exercise list so it reads as "do all the upper work, then all the lower
// work," never alternating back and forth between regions set by set.
const REGION_ORDER: MuscleTag[] = ["chest", "back", "shoulders", "biceps", "triceps", "traps", "forearms", "quads", "hamstrings", "glutes", "calves", "core"];

function groupByRegion(muscles: MuscleTag[]): MuscleTag[] {
  return [...muscles].sort((a, b) => REGION_ORDER.indexOf(a) - REGION_ORDER.indexOf(b));
}

// Recognizable, well-established lifts — bench press, squat, deadlift, rows,
// pull-ups, and their common variations. Biased toward over obscure/niche
// picks from the imported library, which is what "make the exercises more
// of the famous ones" asks for.
const FAMOUS_PATTERN =
  /\b(bench press|back squat|front squat|squat|deadlift|overhead press|military press|shoulder press|arnold press|barbell row|bent[- ]over row|pendlay row|lat pulldown|pull-?up|chin-?up|dip|hip thrust|leg press|lunge|bicep curl|barbell curl|hammer curl|tricep (pushdown|extension)|skull crusher|face pull|plank|crunch|calf raise|push-?up|incline (bench )?press|decline (bench )?press|good morning|farmer'?s? walk|clean|snatch|thruster)\b/i;

// "balanced" applies no bias at all. Every other option reuses the same
// split groups the day-labeling logic already knows about.
const FOCUS_GROUPS: Record<GenerateFocus, MuscleTag[]> = {
  balanced: [],
  upper: UPPER,
  lower: LOWER,
  push: PUSH,
  pull: PULL,
};

// Stable-sorts a muscle list so the focus group floats to the front without
// disturbing recovery order within each half. Applied twice: once globally
// (so a focus muscle wins a slot over a non-focus one when musclesPerDay *
// daysPerWeek is too small to cover every muscle) and once per day (so a
// focus muscle lands earlier in that day's list, which is what gets it an
// extra exercise slot in buildDayExercises once a day's exercise count
// exceeds its distinct muscle count).
function prioritizeFocus(muscles: MuscleTag[], focus: GenerateFocus): MuscleTag[] {
  const group = FOCUS_GROUPS[focus];
  if (group.length === 0) return muscles;
  const inFocus = muscles.filter((m) => group.includes(m));
  const rest = muscles.filter((m) => !group.includes(m));
  return [...inFocus, ...rest];
}

// Some library rows carry an `equipment` tag that doesn't match what the
// exercise is actually named after (the source dataset's "bodyweight" means
// "no added external weight," not "no apparatus at all": an inverse leg curl
// done on a cable machine is tagged bodyweight there). The name is a more
// reliable signal than the column for ruling out apparatus a home user
// genuinely doesn't have, so equipment-restricted tiers deny by name too,
// not just by the (sometimes wrong) equipment column.
const EQUIPMENT_NAME_DENYLIST: Record<Exclude<GenerateEquipment, "gym">, RegExp> = {
  bodyweight: /\b(machine|cable|barbell|dumbbell|smith|leverage|pulley|kettlebell|plate|band)\b/i,
  dumbbells: /\b(machine|cable|barbell|smith|leverage|pulley)\b/i,
};

export function matchesEquipment(exercise: Exercise, equipment: GenerateEquipment): boolean {
  if (equipment === "gym") return true;
  if (EQUIPMENT_NAME_DENYLIST[equipment].test(exercise.name)) return false;
  if (equipment === "bodyweight") return !exercise.equipment || exercise.equipment === "bodyweight";
  // dumbbells: home-friendly, dumbbell or bodyweight work, nothing needing a rack/machine/cable.
  return !exercise.equipment || exercise.equipment === "bodyweight" || exercise.equipment === "dumbbell";
}

// Ranks candidates for one muscle slot: an admin-curated top pick for this
// muscle first, then the user's own starred/favorited exercises, then
// whatever's left. Reuses the exact same signal the Exercise Library and
// picker already sort by, so "smart" here means "matches what you already
// gravitate toward," not an opaque black box.
export function pickExercise(pool: Exercise[], muscle: MuscleTag, usedIds: Set<string>, preferCompound: boolean): Exercise | null {
  const candidates = pool.filter((e) => !usedIds.has(e.id) && (e.muscleGroups[0] as MuscleTag | undefined) === muscle);
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => {
    const aStar = a.starredMuscles.includes(muscle) ? 1 : 0;
    const bStar = b.starredMuscles.includes(muscle) ? 1 : 0;
    if (aStar !== bStar) return bStar - aStar;
    const aFamous = FAMOUS_PATTERN.test(a.name) ? 1 : 0;
    const bFamous = FAMOUS_PATTERN.test(b.name) ? 1 : 0;
    if (aFamous !== bFamous) return bFamous - aFamous;
    const aFav = a.isFavorite ? 1 : 0;
    const bFav = b.isFavorite ? 1 : 0;
    if (aFav !== bFav) return bFav - aFav;
    if (preferCompound) {
      const aCompound = a.category === "compound" ? 1 : 0;
      const bCompound = b.category === "compound" ? 1 : 0;
      if (aCompound !== bCompound) return bCompound - aCompound;
    }
    return 0;
  });
  return candidates[0];
}

// Fills a day's exercise list one muscle at a time (all of muscle A's
// exercises, then all of muscle B's, ...) instead of round-robin cycling
// through every muscle each pass — round-robin is what produced "upper,
// lower, upper, lower" alternating order within a single session. Each
// muscle gets as even a share of `exercisesPerDay` as divides, with any
// remainder going to the earlier muscles in the (region-grouped) list; a
// muscle that runs out of fresh candidates hands its unused slots to the
// next one instead of leaving the session short.
function buildDayExercises(muscles: MuscleTag[], pool: Exercise[], usedIds: Set<string>, exercisesPerDay: number): Exercise[] {
  if (muscles.length === 0) return [];
  const base = Math.floor(exercisesPerDay / muscles.length);
  const extra = exercisesPerDay % muscles.length;
  const picked: Exercise[] = [];
  let carry = 0;
  muscles.forEach((muscle, i) => {
    const quota = base + (i < extra ? 1 : 0) + carry;
    carry = 0;
    let got = 0;
    while (got < quota) {
      const candidate = pickExercise(pool, muscle, usedIds, got === 0);
      if (!candidate) break;
      usedIds.add(candidate.id);
      picked.push(candidate);
      got++;
    }
    carry += quota - got;
  });
  if (carry > 0) {
    for (const muscle of muscles) {
      while (carry > 0) {
        const candidate = pickExercise(pool, muscle, usedIds, false);
        if (!candidate) break;
        usedIds.add(candidate.id);
        picked.push(candidate);
        carry--;
      }
      if (carry === 0) break;
    }
  }
  return picked;
}

function noteFor(exercise: Exercise, beginnerNotes: boolean): string | null {
  if (!beginnerNotes) return null;
  return exercise.category === "compound"
    ? "Compound movement. Prioritize form over weight, especially on your first few sessions with it."
    : "Accessory movement. Moderate weight, controlled tempo.";
}

// Picks a recognizable name for a day's muscle list when it closely matches
// a well-known split (Push/Pull/Legs, Upper/Lower) — purely cosmetic
// labeling. The muscles themselves were already chosen by recovery ranking
// regardless of what this returns.
function inferBaseLabel(muscles: MuscleTag[]): string {
  if (muscles.length >= 7) return "Full Body";
  const allIn = (group: MuscleTag[]) => muscles.every((m) => group.includes(m));
  if (allIn(PUSH)) return "Push";
  if (allIn(PULL)) return "Pull";
  if (allIn(LEGS)) return "Legs";
  if (allIn(UPPER)) return "Upper";
  if (allIn(LOWER)) return "Lower";
  return "Day";
}

function labelDays(dayMuscles: MuscleTag[][]): string[] {
  const baseLabels = dayMuscles.map(inferBaseLabel);
  const counts: Record<string, number> = {};
  for (const l of baseLabels) counts[l] = (counts[l] ?? 0) + 1;
  const seen: Record<string, number> = {};
  return baseLabels.map((l, i) => {
    if (l === "Day") return `Day ${i + 1}`;
    if (counts[l] <= 1) return l;
    seen[l] = (seen[l] ?? 0) + 1;
    return `${l} ${DAY_LETTERS[seen[l] - 1]}`;
  });
}

// Builds a descriptive name from what was actually generated, then
// disambiguates against the user's existing routine names the same way
// "Copy" routines already do (name, then "name (2)", "name (3)", ...) so
// generating the same shape of plan twice in a row never hits the server's
// duplicate-name rejection.
async function buildUniqueName(daysPerWeek: number, dayLabels: string[], goal: GenerateGoal, beginner: boolean): Promise<string> {
  const splitBase = new Set(dayLabels.map((l) => l.replace(/ [A-F]$/, "")));
  const splitWord =
    splitBase.size === 1 && splitBase.has("Full Body")
      ? "Full Body"
      : splitBase.has("Push") && splitBase.has("Pull") && splitBase.has("Legs")
        ? "Push Pull Legs"
        : splitBase.has("Upper") && splitBase.has("Lower")
          ? "Upper Lower"
          : "Custom";

  const base = beginner ? `Beginner ${daysPerWeek}-Day Full Body Plan` : `${daysPerWeek}-Day ${splitWord} ${GOAL_LABEL[goal]} Plan`;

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

// The single entry point both tiers call — beginner tier just supplies
// sensible fixed defaults and beginnerNotes: true before calling this; there
// is no separate "beginner algorithm" to maintain.
export async function generateProgram(opts: GenerateOptions): Promise<ProgramDetail> {
  const [allExercises, sessions] = await Promise.all([getExercises(), listSessions()]);
  const pool = allExercises.filter((e) => matchesEquipment(e, opts.equipment));

  const muscleInfo = computeMuscleInfo(sessions);
  const rankedMuscles = prioritizeFocus(
    [...GRANULAR].sort((a, b) => muscleInfo[a].hl - muscleInfo[b].hl),
    opts.focus
  );

  // The one place recovery data actually drives the plan: which muscles land
  // on which day, for every day count (not just low ones). Chunk the
  // recovery-ranked list into `musclesPerDay`-sized groups and cycle them
  // across the requested days. Focus muscles were already moved to the front
  // above, so when there isn't room for all 12 muscles, they're the ones
  // that win a slot.
  const dayMuscles: MuscleTag[][] = Array.from({ length: opts.daysPerWeek }, () => []);
  for (let i = 0; i < opts.daysPerWeek * opts.musclesPerDay; i++) {
    dayMuscles[i % opts.daysPerWeek].push(rankedMuscles[i % rankedMuscles.length]);
  }
  // De-dupe a muscle appearing twice in the same day (only possible when
  // musclesPerDay * daysPerWeek exceeds 12 and wraps back around) — a day
  // "training" the same muscle twice from two cycle passes isn't useful,
  // better to keep the list distinct and just shorter for that day. Then
  // re-prioritize within the day too, so a focus muscle sharing a day with
  // non-focus muscles is the one that picks up any extra exercise slots.
  const dedupedDayMuscles = dayMuscles.map((muscles) => prioritizeFocus(Array.from(new Set(muscles)), opts.focus));

  const dayLabels = labelDays(dedupedDayMuscles);
  const scheme = SET_SCHEME[opts.goal];
  const exercisesPerDay = EXERCISES_PER_DAY[opts.sessionLength];

  const usedIds = new Set<string>();
  const days: CustomRoutineDay[] = dedupedDayMuscles.map((muscles, i) => {
    const exercises = buildDayExercises(groupByRegion(muscles), pool, usedIds, exercisesPerDay);
    return {
      label: dayLabels[i],
      exercises: exercises.map((ex) => ({
        exerciseId: ex.id,
        notes: noteFor(ex, opts.beginnerNotes),
        sets: Array.from({ length: scheme.sets }, () => ({ targetReps: scheme.reps })),
      })),
    };
  });

  const usableDays = days.filter((d) => d.exercises.length > 0);
  if (usableDays.length === 0) {
    throw new Error("Not enough exercises match that equipment to build a plan. Try a different equipment option.");
  }

  const name = await buildUniqueName(opts.daysPerWeek, dayLabels, opts.goal, opts.beginnerNotes);
  return createCustomProgram({ name, days: usableDays });
}
