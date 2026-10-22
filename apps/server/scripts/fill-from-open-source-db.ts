// Final-pass fill for the exercises ExerciseDB (v1 and v2, both RapidAPI/
// AscendAPI products) genuinely don't have under any trustworthy name: pulls
// real, correctly-named matches from the open-source free-exercise-db
// dataset (github.com/yuhonas/free-exercise-db, mirrored via jsdelivr — no
// key, no rate limit). Every name below was verified to exist verbatim in
// that dataset before being added here (see conversation/README for the
// verification pass). Uses real photos, not the animated-character
// illustrations the rest of the library uses — a deliberate tradeoff:
// correctly-named real photos over incorrectly-labeled illustrations.
//
// Run with: npm run fill:open-source

import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const IMAGE_BASE = "https://cdn.jsdelivr.net/gh/yuhonas/free-exercise-db@main/exercises";

// target exercise name -> free-exercise-db image folder (its `id`, which is
// the name with spaces/slashes replaced by underscores).
const SUBSTITUTES: Record<string, string> = {
  "Ab Wheel Rollout": "Ab_Roller",
  "Barbell Curl": "Barbell_Curl",
  "Barbell Row": "Bent_Over_Barbell_Row",
  "Cable row (very wide grip vikings)": "Seated_Cable_Rows",
  "Chest press machine": "Machine_Bench_Press",
  "Close grip bench": "Close-Grip_Barbell_Bench_Press",
  "DB flat press": "Dumbbell_Bench_Press",
  Deadlift: "Barbell_Deadlift",
  Dip: "Parallel_Bar_Dip",
  "Dumbbell Curl": "Dumbbell_Bicep_Curl",
  "Dumbbell Row": "One-Arm_Dumbbell_Row",
  "Face Pull": "Face_Pull",
  Forearms: "Wrist_Roller",
  "Front Squat": "Front_Barbell_Squat",
  "Hip Thrust": "Barbell_Hip_Thrust",
  "Lat Pulldown": "Wide-Grip_Lat_Pulldown",
  "Leg Curl": "Lying_Leg_Curls",
  "Leg Extension": "Leg_Extensions",
  "Leg Press": "Leg_Press",
  "Normal bench": "Barbell_Bench_Press_-_Medium_Grip",
  "Oblique work": "Barbell_Side_Bend",
  OHP: "Standing_Military_Press",
  "Overhand triceps cable": "Triceps_Pushdown",
  "Overhead Press": "Standing_Military_Press",
  "Paused bench (3-2-0 tempo)": "Barbell_Bench_Press_-_Medium_Grip",
  Plank: "Plank",
  "Cable Crunch": "Cable_Crunch",
  "Seated Cable Row": "Seated_Cable_Rows",
  "Seated DB curl": "Seated_Dumbbell_Curl",
  "Side Plank": "Push_Up_to_Side_Plank",
  "Skull Crusher": "EZ-Bar_Skullcrusher",
  "Squat (heavy)": "Barbell_Squat",
  "Squat (light)": "Barbell_Squat",
  "Triceps Pushdown": "Triceps_Pushdown",
  // No literal "wall sit" exists in this dataset either — closest real
  // full-body isometric-adjacent movement available. Flagged, not a confident match.
  "Wall Sit": "Bodyweight_Squat",
  "Weighted dips": "Parallel_Bar_Dip",
  "Weighted pull-ups": "Weighted_Pull_Ups",
};

async function main() {
  const all = await prisma.exercise.findMany();
  const byLowerName = new Map(all.map((e) => [e.name.toLowerCase(), e]));

  let updated = 0;
  let missing = 0;

  for (const [targetName, imageId] of Object.entries(SUBSTITUTES)) {
    const target = byLowerName.get(targetName.toLowerCase());
    if (!target) {
      console.warn(`[no such exercise] "${targetName}" — skipping.`);
      missing++;
      continue;
    }

    const imageUrl = `${IMAGE_BASE}/${imageId}/0.jpg`;
    await prisma.exercise.update({
      where: { id: target.id },
      data: { demoImageUrl: imageUrl, lastSynced: new Date() },
    });
    console.log(`[updated] "${targetName}" <- "${imageId.replace(/_/g, " ")}"`);
    updated++;
  }

  console.log("\n--- Open-source fill summary ---");
  console.log(`Updated: ${updated}`);
  console.log(`Missing: ${missing}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
