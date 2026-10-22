// One-off, hand-curated: for the exercises that `sync-exercise-media` and
// `rename-unmatched-exercises` correctly refused to auto-match (no confident
// name correspondence in ExerciseDB), this fills in a *representative* image
// borrowed from the closest real exercise already in the library — picked by
// hand for semantic closeness (e.g. "Face Pull" -> "Rear delt reverse fly",
// both rear-delt isolation), not by name-similarity score, since several of
// these have zero shared words with their best real-world analog.
//
// Deliberately only sets `demoImageUrl` (never `externalId` or `name`) — the
// image is a stand-in, not a claim that these are the same ExerciseDB
// exercise. Doesn't touch anything with its own imageUrl/demoImageUrl already.
//
// Run with: npm run fill:picture-substitutes

import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

// target exercise name -> name of the real, already-imaged exercise to
// borrow a picture from. Review/adjust freely — this is a judgment call,
// not a computed result.
const SUBSTITUTES: Record<string, string> = {
  "Ab Wheel Rollout": "Hanging Leg Raise",
  "Barbell Curl": "Hammer curl",
  "Barbell Row": "One Arm Bent-over Row",
  "Cable row (very wide grip vikings)": "Seated Row with Towel",
  "Chest press machine": "Bench Press",
  "Close grip bench": "Bench Press",
  "DB flat press": "Bench Press",
  Deadlift: "Romanian Deadlift",
  Dip: "Chest Dip",
  "Dumbbell Curl": "Hammer curl",
  "Dumbbell Row": "Dumbbell One Arm Bent-over Row",
  "Face Pull": "Rear delt reverse fly",
  Forearms: "Forearm - Supination - Articulations",
  "Front Squat": "Squat",
  "Hip Thrust": "Hip Thrusts",
  "Lat Pulldown": "Wide Grip Pull-Up",
  "Leg Curl": "Single Leg Squat",
  "Leg Extension": "Single Leg Squat",
  "Leg Press": "Squat",
  "Normal bench": "Bench Press",
  "Oblique work": "Dumbbell Side Bend",
  OHP: "Dumbbell Shoulder Press",
  "Overhand triceps cable": "Triceps Press",
  "Overhead Press": "Dumbbell Shoulder Press",
  "Paused bench (3-2-0 tempo)": "Bench Press",
  Plank: "Front Plank",
  "Cable Crunch": "Crunch Floor",
  "Seated Cable Row": "Seated Row with Towel",
  "Seated DB curl": "Hammer curl",
  "Side Plank": "Dumbbell Side Bend",
  "Skull Crusher": "Triceps Press",
  "Squat (heavy)": "Squat",
  "Squat (light)": "Squat",
  "Triceps Pushdown": "Triceps Press",
  "Wall Sit": "Squat",
  "Weighted dips": "Chest Dip",
  "Weighted pull-ups": "Wide Grip Pull-Up",
};

async function main() {
  const all = await prisma.exercise.findMany();
  const byLowerName = new Map(all.map((e) => [e.name.toLowerCase(), e]));

  let filled = 0;
  let skippedAlreadyHasImage = 0;
  let missingSource = 0;

  for (const [targetName, sourceName] of Object.entries(SUBSTITUTES)) {
    const target = byLowerName.get(targetName.toLowerCase());
    if (!target) {
      console.warn(`[no such exercise] "${targetName}" — skipping (may have been renamed/deleted since).`);
      continue;
    }
    if (target.imageUrl || target.demoImageUrl) {
      console.log(`[already has an image] "${targetName}" — left alone.`);
      skippedAlreadyHasImage++;
      continue;
    }

    const source = byLowerName.get(sourceName.toLowerCase());
    const sourceImage = source?.demoImageUrl ?? source?.imageUrl ?? null;
    if (!source || !sourceImage) {
      console.warn(`[source has no image] "${targetName}" -> "${sourceName}" — can't borrow, skipping.`);
      missingSource++;
      continue;
    }

    await prisma.exercise.update({
      where: { id: target.id },
      data: { demoImageUrl: sourceImage, lastSynced: new Date() },
    });
    console.log(`[filled] "${targetName}" <- "${sourceName}"`);
    filled++;
  }

  console.log("\n--- Fill summary ---");
  console.log(`Filled:                 ${filled}`);
  console.log(`Already had an image:   ${skippedAlreadyHasImage}`);
  console.log(`Source missing/no image: ${missingSource}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
