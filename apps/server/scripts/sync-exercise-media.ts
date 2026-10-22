// One-off sync: for every exercise already in the DB, search ExerciseDB by
// name and write back externalId + demoImageUrl on a confident match.
//
// Run with: npm run sync:exercise-media
//
// This is the *only* place in the codebase that calls RapidAPI — the app's
// own GET /api/exercises/:id/media route just reads back what this script
// already wrote, so normal app usage never touches RapidAPI's rate limits.

import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { assertExerciseMediaConfigured, searchExercisesByName } from "../src/services/exerciseMedia.service";
import { CONFIDENCE_THRESHOLD, matchExerciseNames } from "../src/services/exerciseNameMatch";

const prisma = new PrismaClient();

// RapidAPI free tiers are typically limited per second — this is a
// deliberately conservative pause between requests, not a tuned value.
const DELAY_BETWEEN_REQUESTS_MS = 400;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// demoImageUrl/externalId/lastSynced are only ever written by this script —
// so if a fresh run no longer confidently matches an exercise (whether
// because ExerciseDB's data changed, or because we just fixed a matching
// bug), clear whatever an earlier run wrote instead of leaving it stale.
// Makes re-running this script safe and self-correcting rather than
// append-only.
async function clearStaleMedia(exercise: { id: string; demoImageUrl: string | null; externalId: string | null; lastSynced: Date | null }) {
  if (!exercise.demoImageUrl && !exercise.externalId && !exercise.lastSynced) return;
  await prisma.exercise.update({
    where: { id: exercise.id },
    data: { externalId: null, demoImageUrl: null, lastSynced: null },
  });
  console.warn(`  cleared previously-synced media (no longer a confident match).`);
}

async function main() {
  assertExerciseMediaConfigured();

  const exercises = await prisma.exercise.findMany({ orderBy: { name: "asc" } });
  console.log(`Syncing media for ${exercises.length} exercise(s)...\n`);

  let matched = 0;
  let skipped = 0;
  let errored = 0;
  const unmatched: string[] = [];

  for (const exercise of exercises) {
    try {
      const candidates = await searchExercisesByName(exercise.name);

      if (candidates.length === 0) {
        console.warn(`[no results] "${exercise.name}" — ExerciseDB returned nothing for this search.`);
        await clearStaleMedia(exercise);
        unmatched.push(exercise.name);
        skipped++;
        await sleep(DELAY_BETWEEN_REQUESTS_MS);
        continue;
      }

      let best = candidates[0];
      let bestScore = matchExerciseNames(exercise.name, best.name).score;
      for (const candidate of candidates.slice(1)) {
        const { score } = matchExerciseNames(exercise.name, candidate.name);
        if (score > bestScore) {
          best = candidate;
          bestScore = score;
        }
      }

      if (bestScore >= CONFIDENCE_THRESHOLD && best.demoImageUrl) {
        await prisma.exercise.update({
          where: { id: exercise.id },
          data: {
            externalId: best.externalId,
            demoImageUrl: best.demoImageUrl,
            lastSynced: new Date(),
          },
        });
        console.log(`[matched ${bestScore.toFixed(2)}] "${exercise.name}" ← "${best.name}"`);
        matched++;
      } else {
        console.warn(
          `[low confidence ${bestScore.toFixed(2)}] "${exercise.name}" — best candidate was "${best.name}"` +
            (best.demoImageUrl ? "" : " (and it had no image anyway)") +
            ". Not writing this one — review manually if you want it matched."
        );
        await clearStaleMedia(exercise);
        unmatched.push(exercise.name);
        skipped++;
      }
    } catch (e) {
      console.error(`[error] "${exercise.name}": ${(e as Error).message}`);
      unmatched.push(exercise.name);
      errored++;
    }

    await sleep(DELAY_BETWEEN_REQUESTS_MS);
  }

  console.log("\n--- Sync summary ---");
  console.log(`Matched:   ${matched}`);
  console.log(`Skipped:   ${skipped}`);
  console.log(`Errored:   ${errored}`);
  if (unmatched.length > 0) {
    console.log("\nExercises to review manually:");
    for (const name of unmatched) console.log(`  - ${name}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
