import type { Icon } from "@phosphor-icons/react";
import { Barbell, ChartBar, Flame, HandFist, Leaf, Lightning, PersonSimple, Target, Trophy } from "@phosphor-icons/react";

export type ExploreLevel = "beginner" | "intermediate" | "pro";
export type ExploreEquipment = "gym" | "bodyweight" | "dumbbells";
export type ExploreGoal = "muscle" | "power" | "lose_weight";

export interface ExploreFilterOption<T extends string> {
  value: T;
  label: string;
  Icon: Icon;
}

export const EXPLORE_LEVEL_OPTIONS: ExploreFilterOption<ExploreLevel>[] = [
  { value: "beginner", label: "Beginner", Icon: Leaf },
  { value: "intermediate", label: "Intermediate", Icon: Flame },
  { value: "pro", label: "Pro", Icon: Trophy },
];

export const EXPLORE_EQUIPMENT_OPTIONS: ExploreFilterOption<ExploreEquipment>[] = [
  { value: "gym", label: "Gym", Icon: Barbell },
  { value: "bodyweight", label: "Bodyweight", Icon: PersonSimple },
  { value: "dumbbells", label: "Dumbbells", Icon: HandFist },
];

export const EXPLORE_GOAL_OPTIONS: ExploreFilterOption<ExploreGoal>[] = [
  { value: "muscle", label: "Muscle Building", Icon: ChartBar },
  { value: "power", label: "Power Building", Icon: Lightning },
  { value: "lose_weight", label: "Lose Weight", Icon: Target },
];

// More advanced levels get more weekly routines — a beginner program keeps it
// to a simple push/pull/legs-ish split, while a pro program has room for a
// more specialized split.
const ROUTINE_COUNT_BY_LEVEL: Record<ExploreLevel, number> = { beginner: 3, intermediate: 4, pro: 5 };

export interface ExploreSet {
  sets: number;
  reps: string; // display string — a range ("8-12"), a fixed count ("5"), or a duration ("30-45 sec")
  restSec: number;
}

export interface ExploreExercise extends ExploreSet {
  name: string;
}

export interface ExploreRoutineDay {
  label: string;
  exercises: ExploreExercise[];
}

export interface ExploreProgram {
  id: string;
  name: string;
  level: ExploreLevel;
  equipment: ExploreEquipment;
  goal: ExploreGoal;
  routineCount: number;
  routines: ExploreRoutineDay[];
}

function optLabel<T extends string>(opts: ExploreFilterOption<T>[], value: T): string {
  return opts.find((o) => o.value === value)!.label;
}

// ---- Routine content generation ----
//
// Every (level, equipment, goal) combination needs real, sensible training —
// not hand-authored 27 times over (that's a lot of near-duplicate content to
// keep consistent), so it's generated from three small building blocks:
//   1. a day-template per level (which movement patterns each day trains,
//      and how many days/week — a beginner full-body split, an intermediate
//      upper/lower split, a pro push/pull/legs/upper/lower split),
//   2. an exercise pool per equipment per movement pattern (so "gym" pulls
//      barbell/machine names, "dumbbells" pulls dumbbell-only names,
//      "bodyweight" pulls calisthenics names for the same pattern),
//   3. a set/rep/rest scheme per goal (power = heavy & low-rep on the main
//      lifts, muscle = moderate volume, lose_weight = high-rep circuits with
//      a short cardio finisher tacked onto every day).

type Pattern = "squat" | "hinge" | "lunge" | "pushH" | "pushV" | "pullH" | "pullV" | "armsIso" | "shouldersIso" | "calves" | "core";

const MAIN_PATTERNS: Pattern[] = ["squat", "hinge", "lunge", "pushH", "pushV", "pullH", "pullV"];

const EXERCISE_POOL: Record<ExploreEquipment, Record<Pattern, string[]>> = {
  gym: {
    squat: ["Barbell Back Squat", "Leg Press", "Front Squat"],
    hinge: ["Conventional Deadlift", "Romanian Deadlift", "Barbell Hip Thrust"],
    lunge: ["Walking Lunge", "Bulgarian Split Squat", "Leg Extension"],
    pushH: ["Barbell Bench Press", "Incline Dumbbell Press", "Chest Press Machine"],
    pushV: ["Overhead Press", "Seated Dumbbell Shoulder Press", "Machine Shoulder Press"],
    pullH: ["Barbell Row", "Seated Cable Row", "Chest-Supported Row"],
    pullV: ["Lat Pulldown", "Pull-Up", "Assisted Pull-Up"],
    armsIso: ["Barbell Curl", "Tricep Pushdown", "EZ-Bar Curl", "Overhead Tricep Extension"],
    shouldersIso: ["Cable Lateral Raise", "Face Pull", "Rear Delt Fly"],
    calves: ["Standing Calf Raise", "Seated Calf Raise"],
    core: ["Cable Crunch", "Hanging Leg Raise", "Plank"],
  },
  dumbbells: {
    squat: ["Dumbbell Goblet Squat", "Dumbbell Front Squat", "Dumbbell Sumo Squat"],
    hinge: ["Dumbbell Romanian Deadlift", "Single-Leg Dumbbell Deadlift", "Dumbbell Hip Thrust"],
    lunge: ["Dumbbell Walking Lunge", "Dumbbell Bulgarian Split Squat", "Dumbbell Step-Up"],
    pushH: ["Dumbbell Bench Press", "Dumbbell Floor Press", "Dumbbell Fly"],
    pushV: ["Dumbbell Shoulder Press", "Arnold Press", "Dumbbell Push Press"],
    pullH: ["Dumbbell Row", "Renegade Row", "Chest-Supported Dumbbell Row"],
    pullV: ["Dumbbell Pullover", "Standing Dumbbell Pullover", "Incline Dumbbell Pullover"],
    armsIso: ["Dumbbell Bicep Curl", "Dumbbell Hammer Curl", "Dumbbell Overhead Tricep Extension", "Dumbbell Kickback"],
    shouldersIso: ["Dumbbell Lateral Raise", "Dumbbell Front Raise", "Dumbbell Rear Delt Fly"],
    calves: ["Standing Dumbbell Calf Raise", "Single-Leg Dumbbell Calf Raise"],
    core: ["Dumbbell Russian Twist", "Plank", "Dumbbell Sit-Up"],
  },
  bodyweight: {
    squat: ["Bodyweight Squat", "Jump Squat", "Pistol Squat"],
    hinge: ["Glute Bridge", "Single-Leg Glute Bridge", "Nordic Hamstring Curl"],
    lunge: ["Walking Lunge", "Reverse Lunge", "Bulgarian Split Squat"],
    pushH: ["Push-Up", "Wide Push-Up", "Diamond Push-Up"],
    pushV: ["Pike Push-Up", "Handstand Push-Up", "Decline Pike Push-Up"],
    pullH: ["Inverted Row", "Towel Row", "Table Row"],
    pullV: ["Pull-Up", "Chin-Up", "Negative Pull-Up"],
    armsIso: ["Close-Grip Push-Up", "Chin-Up Hold", "Bench Dip", "Diamond Push-Up"],
    shouldersIso: ["Pike Shoulder Tap", "Lateral Plank Walk", "Y-Raise Hold"],
    calves: ["Standing Calf Raise", "Single-Leg Calf Raise"],
    core: ["Plank", "Hanging Leg Raise", "Mountain Climber"],
  },
};

const CARDIO_FINISHER: Record<ExploreEquipment, string[]> = {
  gym: ["Rowing Machine Sprint", "Assault Bike Sprint", "Battle Ropes"],
  dumbbells: ["Dumbbell Thrusters", "Dumbbell Snatch", "Man Makers"],
  bodyweight: ["Burpees", "Star Jump", "Mountain Climber"],
};

interface DayTemplate {
  label: string;
  patterns: Pattern[];
}

const DAY_TEMPLATES_BY_LEVEL: Record<ExploreLevel, DayTemplate[]> = {
  beginner: [
    { label: "Full Body A", patterns: ["squat", "pushH", "pullH", "core"] },
    { label: "Full Body B", patterns: ["hinge", "pushV", "pullV", "core"] },
    { label: "Full Body C", patterns: ["lunge", "pushH", "pullH", "calves"] },
  ],
  intermediate: [
    { label: "Upper A", patterns: ["pushH", "pullH", "pushV", "armsIso"] },
    { label: "Lower A", patterns: ["squat", "hinge", "lunge", "calves"] },
    { label: "Upper B", patterns: ["pushV", "pullV", "pullH", "shouldersIso"] },
    { label: "Lower B", patterns: ["hinge", "squat", "lunge", "core"] },
  ],
  pro: [
    { label: "Push", patterns: ["pushH", "pushV", "shouldersIso", "armsIso"] },
    { label: "Pull", patterns: ["pullH", "pullV", "armsIso", "shouldersIso"] },
    { label: "Legs", patterns: ["squat", "hinge", "lunge", "calves"] },
    { label: "Upper", patterns: ["pushH", "pullH", "pushV", "pullV"] },
    { label: "Lower", patterns: ["hinge", "squat", "lunge", "core"] },
  ],
};

function setScheme(goal: ExploreGoal, pattern: Pattern): ExploreSet {
  const isMain = MAIN_PATTERNS.includes(pattern);
  if (goal === "lose_weight") return { sets: 3, reps: "15-20", restSec: 35 };
  if (goal === "power") return isMain ? { sets: 5, reps: "3-5", restSec: 150 } : { sets: 3, reps: "6-8", restSec: 90 };
  // muscle
  return isMain ? { sets: 4, reps: "8-12", restSec: 75 } : { sets: 3, reps: "10-15", restSec: 60 };
}

function buildRoutines(level: ExploreLevel, equipment: ExploreEquipment, goal: ExploreGoal): ExploreRoutineDay[] {
  const pool = EXERCISE_POOL[equipment];
  const useCount: Partial<Record<Pattern, number>> = {};

  function pickExercise(pattern: Pattern): string {
    const options = pool[pattern];
    const idx = (useCount[pattern] ?? 0) % options.length;
    useCount[pattern] = (useCount[pattern] ?? 0) + 1;
    return options[idx];
  }

  return DAY_TEMPLATES_BY_LEVEL[level].map((day, dayIndex) => {
    const exercises: ExploreExercise[] = day.patterns.map((pattern) => ({
      name: pickExercise(pattern),
      ...setScheme(goal, pattern),
    }));
    if (goal === "lose_weight") {
      const finisherOptions = CARDIO_FINISHER[equipment];
      exercises.push({ name: finisherOptions[dayIndex % finisherOptions.length], sets: 3, reps: "30-45 sec", restSec: 20 });
    }
    return { label: day.label, exercises };
  });
}

// One program per level × equipment × goal combination, so every filter
// combination the user can pick always resolves to at least one result.
export const EXPLORE_PROGRAMS: ExploreProgram[] = EXPLORE_LEVEL_OPTIONS.flatMap((lvl) =>
  EXPLORE_EQUIPMENT_OPTIONS.flatMap((eq) =>
    EXPLORE_GOAL_OPTIONS.map((goal) => ({
      id: `${lvl.value}-${eq.value}-${goal.value}`,
      name: `${optLabel(EXPLORE_LEVEL_OPTIONS, lvl.value)} ${optLabel(EXPLORE_EQUIPMENT_OPTIONS, eq.value)} — ${optLabel(EXPLORE_GOAL_OPTIONS, goal.value)}`,
      level: lvl.value,
      equipment: eq.value,
      goal: goal.value,
      routineCount: ROUTINE_COUNT_BY_LEVEL[lvl.value],
      routines: buildRoutines(lvl.value, eq.value, goal.value),
    }))
  )
);

export function getExploreProgram(id: string): ExploreProgram | undefined {
  return EXPLORE_PROGRAMS.find((p) => p.id === id);
}
