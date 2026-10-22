// One-off: hand-curate the "top 15 picks" per muscle, since there's no
// cross-user usage data to rank by yet (just one real user today). Each
// muscle gets an ordered list of exact-name patterns describing well-known,
// commonly-trained exercises for it (anchored with ^...$ rather than loose
// keyword matching — a loose /barbell.*row/i, for instance, would pick
// whatever "Barbell ... Row" sorts first alphabetically in this library's
// naming rather than the actually-iconic one, so every pattern below was
// checked against this library's real exercise names first); for each
// pattern, the first matching exercise whose PRIMARY target is this muscle
// (not just a secondary/stabilizer hit — a Romanian Deadlift's primary is
// glutes, its secondary includes hamstrings/back, and should only ever be a
// glutes pick, not a back or hamstrings one) gets `starredMuscles` updated to
// include that muscle.
//
// Safe to re-run — always recomputes from scratch per muscle rather than
// accumulating, so adjusting a pattern list and re-running corrects it.
//
// Run with: npm run star:top-exercises

import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { mapGymvisualMuscle } from "../src/services/exerciseDbTaxonomy";

const prisma = new PrismaClient();

// `Exercise.muscleGroups` is primary+secondary combined (see
// import-exercises.ts's `mappedMuscles`) — not usable here on its own.
// `Exercise.primaryMuscles` holds the dataset's raw (unmapped) target term,
// so it has to be run back through the same mapper used at import time to
// land on this app's muscle tags (chest/back/biceps/...). Rows without a
// dataset-sourced `primaryMuscles` (older API-sync import) already store a
// single primary-only group in `muscleGroups`, so that's the fallback.
function primaryMusclesOf(e: { primaryMuscles: string | null; muscleGroups: string }): string[] {
  if (e.primaryMuscles) {
    const raw = JSON.parse(e.primaryMuscles) as string[];
    const mapped = raw.map(mapGymvisualMuscle).filter((m): m is string => !!m);
    if (mapped.length > 0) return mapped;
  }
  return JSON.parse(e.muscleGroups) as string[];
}

const FREE_WEIGHT_EQUIPMENT = new Set(["barbell", "dumbbell", "bodyweight", "kettlebell"]);

function exact(name: string): RegExp {
  return new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
}

const PICK_COUNT = 15;

// Ordered — first pattern is the single most iconic pick for that muscle.
// Each muscle gets up to PICK_COUNT names; a name with zero matches in this
// library is just skipped (reported at the end) rather than failing the
// whole run — a few muscles (traps, hamstrings, forearms) simply don't have
// 15 distinct well-known lifts in this specific dataset.
const MUSCLE_PICKS: Record<string, RegExp[]> = {
  chest: [
    "Barbell Bench Press",
    "Barbell Incline Bench Press",
    "Dumbbell Bench Press",
    "Push-Up",
    "Chest Dip",
    "Barbell Decline Bench Press",
    "Dumbbell Incline Bench Press",
    "Dumbbell Fly",
    "Dumbbell Incline Fly",
    "Cable Incline Fly",
    "Smith Bench Press",
    "Incline Push-Up",
    "Dumbbell Decline Bench Press",
    "Dumbbell Pullover",
    "Decline Push-Up",
  ].map(exact),
  back: [
    "Pull-Up",
    "Chin-Up",
    "Barbell Bent Over Row",
    "Cable Lat Pulldown Full Range Of Motion",
    "Dumbbell Bent Over Row",
    "Lever Seated Row",
    "Barbell Pendlay Row",
    "Wide Grip Pull-Up",
    "Lever T Bar Row",
    "Cable Seated Row",
    "Hyperextension",
    "Inverted Row",
    "Barbell Incline Row",
    "Smith Bent Over Row",
    "Dumbbell One Arm Bent-Over Row",
  ].map(exact),
  shoulders: [
    "Barbell Seated Behind Head Military Press",
    "Dumbbell Seated Shoulder Press",
    "Dumbbell Arnold Press",
    "Dumbbell Lateral Raise",
    "Barbell Upright Row",
    "Dumbbell Front Raise",
    "Dumbbell Rear Lateral Raise",
    "Cable Lateral Raise",
    "Smith Shoulder Press",
    "Dumbbell Push Press",
    "Dumbbell Standing Overhead Press",
    "Lever Shoulder Press",
    "Dumbbell Seated Lateral Raise",
    "Dumbbell Reverse Fly",
    "Barbell Standing Wide Military Press",
  ].map(exact),
  biceps: [
    "Barbell Curl",
    "Dumbbell Biceps Curl",
    "Dumbbell Hammer Curl",
    "Barbell Preacher Curl",
    "Ez Barbell Curl",
    "Cable Curl",
    "Dumbbell Concentration Curl",
    "Dumbbell Seated Hammer Curl",
    "Barbell Reverse Curl",
    "Dumbbell Zottman Curl",
    "Cable Hammer Curl (With Rope)",
    "Dumbbell Incline Curl",
    "Smith Machine Bicep Curl",
    "Dumbbell Preacher Curl",
    "Barbell Drag Curl",
  ].map(exact),
  triceps: [
    "Barbell Close-Grip Bench Press",
    "Diamond Push-Up",
    "Barbell Lying Triceps Extension Skull Crusher",
    "Cable Pushdown",
    "Dumbbell Kickback",
    "Triceps Dip",
    "Cable Triceps Pushdown (V-Bar)",
    "Dumbbell Seated Triceps Extension",
    "Ez-Bar Close-Grip Bench Press",
    "Bench Dip On Floor",
    "Dumbbell Standing Triceps Extension",
    "Smith Close-Grip Bench Press",
    "Cable Overhead Triceps Extension (Rope Attachment)",
    "Ring Dips",
    "Dumbbell Lying Triceps Extension",
  ].map(exact),
  quads: [
    "Dumbbell Goblet Squat",
    "Lever Leg Extension",
    "Lever Alternate Leg Press",
    "Barbell Bench Front Squat",
    "Dumbbell Step-Up Lunge",
    "Split Squats",
    "Dumbbell Single Leg Split Squat",
    "Barbell Single Leg Split Squat",
    "Sissy Squat",
    "Resistance Band Leg Extension",
    "Barbell Side Split Squat",
    "Smith Single Leg Split Squat",
    "Dumbbell Step-Up Split Squat",
    "Band Single Leg Split Squat",
    "Walking High Knees Lunge",
  ].map(exact),
  hamstrings: [
    "Barbell Good Morning",
    "Barbell Straight Leg Deadlift",
    "Glute-Ham Raise",
    "Lever Lying Leg Curl",
    "Lever Seated Leg Curl",
    "Lever Kneeling Leg Curl",
    "Standing Single Leg Curl",
    "Inverse Leg Curl (Bench Support)",
    "Lever Lying Two-One Leg Curl",
    "Cable Assisted Inverse Leg Curl",
    "Dumbbell Lying Femoral",
    "Self Assisted Inverse Leg Curl",
    "Power Clean",
    "Kettlebell Hang Clean",
    "Inverse Leg Curl (On Pull-Up Cable Machine)",
  ].map(exact),
  glutes: [
    "Barbell Deadlift",
    "Barbell Romanian Deadlift",
    "Barbell Sumo Deadlift",
    "Resistance Band Hip Thrusts On Knees (Female)",
    "Barbell Glute Bridge",
    "Barbell Front Squat",
    "Barbell Full Squat",
    "Barbell Hack Squat",
    "Barbell Step-Up",
    "Barbell Lunge",
    "Dumbbell Squat",
    "Walking Lunge",
    "Kettlebell Swing",
    "Trap Bar Deadlift",
    "Barbell Rack Pull",
  ].map(exact),
  calves: [
    "Barbell Standing Calf Raise",
    "Barbell Seated Calf Raise",
    "Donkey Calf Raise",
    "Dumbbell Seated Calf Raise",
    "Dumbbell Standing Calf Raise",
    "Lever Calf Press",
    "Lever Seated Calf Raise",
    "Smith Standing Leg Calf Raise",
    "Jump Rope",
    "Dumbbell Single Leg Calf Raise",
    "Cable Standing Calf Raise",
    "Lever Standing Calf Raise",
    "Bodyweight Standing Calf Raise",
    "Hack Calf Raise",
    "One Leg Floor Calf Raise",
  ].map(exact),
  core: [
    "3/4 Sit-Up",
    "Russian Twist",
    "Hanging Leg Raise",
    "Mountain Climber",
    "Bodyweight Incline Side Plank",
    "Cable Standing Crunch",
    "Weighted Russian Twist",
    "Hanging Oblique Knee Raise",
    "Crunch Floor",
    "Reverse Crunch",
    "Band Bicycle Crunch",
    "Dead Bug",
    "Wheel Rollerout",
    "Barbell Rollerout",
    "Captains Chair Straight Leg Raise",
  ].map(exact),
  forearms: [
    "Barbell Wrist Curl",
    "Barbell Reverse Wrist Curl",
    "Dumbbell One Arm Wrist Curl",
    "Cable Wrist Curl",
    "Barbell Palms Down Wrist Curl Over A Bench",
    "Barbell Palms Up Wrist Curl Over A Bench",
    "Dumbbell Finger Curls",
    "Lever Gripper Hands",
    "Weighted Standing Hand Squeeze",
    "Wrist Rollerer",
    "Smith Standing Back Wrist Curl",
    "Cable Reverse Wrist Curl",
    "Dumbbell Seated Palms Up Wrist Curl",
    "Finger Curls",
    "Kettlebell Alternating Hang Clean",
  ].map(exact),
  traps: [
    "Barbell Shrug",
    "Dumbbell Shrug",
    "Smith Shrug",
    "Cable Shrug",
    "Band Shrug",
    "Kettlebell Sumo High Pull",
    "Lever Shrug",
    "Dumbbell Incline Shrug",
    "Dumbbell Decline Shrug",
    "Lever Gripless Shrug",
    "Smith Back Shrug",
    "Scapular Pull-Up",
    "Scapula Dips",
    "Dumbbell Decline Shrug V. 2",
    "Lever Gripless Shrug V. 2",
  ].map(exact),
};

async function main() {
  const exercises = await prisma.exercise.findMany({ orderBy: { name: "asc" } });
  const parsed = exercises.map((e) => ({ ...e, muscles: primaryMusclesOf(e) }));

  const starredFor = new Map<string, Set<string>>(); // exerciseId -> set of muscles

  for (const [muscle, patterns] of Object.entries(MUSCLE_PICKS)) {
    const pool = parsed.filter((e) => e.muscles.includes(muscle));
    const usedIds = new Set<string>();
    let found = 0;
    for (const pattern of patterns) {
      if (found >= PICK_COUNT) break;
      const candidates = pool.filter((e) => !usedIds.has(e.id) && pattern.test(e.name));
      if (candidates.length === 0) {
        console.warn(`[${muscle}] no match for ${pattern}`);
        continue;
      }
      // Prefer free-weight/bodyweight over machine/cable when a pattern has
      // multiple hits — more "iconic"/recognizable pick for a top-N list.
      const pick =
        candidates.find((e) => e.equipment && FREE_WEIGHT_EQUIPMENT.has(e.equipment)) ?? candidates[0];
      usedIds.add(pick.id);
      found++;
      if (!starredFor.has(pick.id)) starredFor.set(pick.id, new Set());
      starredFor.get(pick.id)!.add(muscle);
      console.log(`[${muscle}] starred "${pick.name}" (matched ${pattern})`);
    }
    if (found < PICK_COUNT) console.warn(`[${muscle}] only found ${found}/${PICK_COUNT} picks`);
  }

  // Clear any previous run's stars not re-picked this time, then write the
  // new set — keeps re-runs idempotent instead of accumulating stale tags.
  await prisma.exercise.updateMany({ data: { starredMuscles: null } });
  for (const [id, muscles] of starredFor) {
    await prisma.exercise.update({ where: { id }, data: { starredMuscles: JSON.stringify([...muscles]) } });
  }

  console.log(`\nStarred ${starredFor.size} distinct exercise(s) across ${Object.keys(MUSCLE_PICKS).length} muscles (target: ${PICK_COUNT}/muscle).`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
