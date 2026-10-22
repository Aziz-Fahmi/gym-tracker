// One-off: for every exercise that still has no synced demo image, try
// harder to find its correct ExerciseDB name (stripping parentheticals like
// "(technique)"/"(heavy)", expanding known abbreviations, and searching each
// variant), then rename it to match — collisions with an already-existing
// exercise are resolved by merging into the existing one only when the
// exercise being renamed has zero logged history (no sets, no routine
// slots); if it has real history, it's left alone and reported rather than
// silently losing/reassigning that history.
//
// Run with: npm run fix:exercise-names

import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { assertExerciseMediaConfigured, searchExercisesByName, ExerciseMediaResult } from "../src/services/exerciseMedia.service";
import { CONFIDENCE_THRESHOLD, matchExerciseNames } from "../src/services/exerciseNameMatch";

const prisma = new PrismaClient();
const DELAY_BETWEEN_REQUESTS_MS = 400;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Known shorthand seen in this specific library — extend as needed.
const ABBREVIATIONS: Record<string, string> = {
  ohp: "overhead press",
  db: "dumbbell",
};

function stripParenthetical(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*$/, "").trim();
}

function expandAbbreviations(name: string): string {
  return name
    .split(/\s+/)
    .map((word) => ABBREVIATIONS[word.toLowerCase()] ?? word)
    .join(" ");
}

function buildQueryVariants(name: string): string[] {
  const variants = new Set<string>();
  variants.add(name);
  variants.add(stripParenthetical(name));
  variants.add(expandAbbreviations(name));
  variants.add(expandAbbreviations(stripParenthetical(name)));
  return [...variants].filter(Boolean);
}

async function countReferences(exerciseId: string): Promise<number> {
  const [sets, slots, programSets, trainingMaxes] = await Promise.all([
    prisma.workoutExerciseEntry.count({ where: { exerciseId } }),
    prisma.programExerciseSlot.count({ where: { exerciseId } }),
    prisma.programSet.count({ where: { exerciseId } }),
    prisma.trainingMax.count({ where: { exerciseId } }),
  ]);
  return sets + slots + programSets + trainingMaxes;
}

async function main() {
  assertExerciseMediaConfigured();

  const exercises = await prisma.exercise.findMany({ where: { demoImageUrl: null }, orderBy: { name: "asc" } });
  console.log(`Trying harder to match ${exercises.length} still-unmatched exercise(s)...\n`);

  let renamed = 0;
  let mergedAway = 0;
  let blockedByHistory = 0;
  let stillUnmatched = 0;

  for (const exercise of exercises) {
    try {
      // Score each candidate against the *cleaned variant* that found it, not
      // just the raw original name — "Squat (heavy)" should score against
      // "Squat" via its stripped-parenthetical variant, not have "heavy"
      // dilute the word-overlap against the untouched original. The same
      // candidate can come back from multiple variant searches (e.g. both
      // the raw and stripped query return "Squat") — always re-score it
      // against each variant rather than only the first one it's seen under,
      // since a later, cleaner variant can score it much higher.
      let best: ExerciseMediaResult | null = null;
      let bestScore = 0;

      for (const variant of buildQueryVariants(exercise.name)) {
        const candidates = await searchExercisesByName(variant);
        for (const candidate of candidates) {
          const { score } = matchExerciseNames(variant, candidate.name);
          if (score > bestScore) {
            best = candidate;
            bestScore = score;
          }
        }
        await sleep(DELAY_BETWEEN_REQUESTS_MS);
      }

      if (!best || bestScore < CONFIDENCE_THRESHOLD || !best.demoImageUrl) {
        console.warn(`[still unmatched] "${exercise.name}"${best ? ` — best was "${best.name}" (${bestScore.toFixed(2)})` : ""}`);
        stillUnmatched++;
        continue;
      }

      // SQLite's default collation is case-sensitive, so a `where: { name: { equals } }`
      // filter could miss a differently-cased duplicate — fetch and compare in JS instead
      // (same convention as apps/server/src/routes/exercises.ts's findDuplicateName).
      const allOthers = await prisma.exercise.findMany({ where: { id: { not: exercise.id } } });
      const collidingExercise = allOthers.find((e) => e.name.toLowerCase() === best!.name.toLowerCase());

      if (!collidingExercise) {
        await prisma.exercise.update({
          where: { id: exercise.id },
          data: {
            name: best.name,
            externalId: best.externalId,
            demoImageUrl: best.demoImageUrl,
            lastSynced: new Date(),
          },
        });
        console.log(`[renamed ${bestScore.toFixed(2)}] "${exercise.name}" → "${best.name}"`);
        renamed++;
        continue;
      }

      // Target name already exists on another row — only safe to consolidate
      // if this row has no logged history; otherwise renaming/deleting it
      // would silently reassign or orphan real training data.
      const refCount = await countReferences(exercise.id);
      if (refCount === 0) {
        await prisma.exercise.delete({ where: { id: exercise.id } });
        console.log(
          `[merged ${bestScore.toFixed(2)}] "${exercise.name}" had no logged history — removed in favor of ` +
            `existing "${collidingExercise.name}".`
        );
        mergedAway++;
      } else {
        console.warn(
          `[blocked] "${exercise.name}" matches existing "${collidingExercise.name}" (${bestScore.toFixed(2)}) but ` +
            `has ${refCount} logged reference(s) — left unchanged. Reassign its sets/slots to ` +
            `"${collidingExercise.name}" by hand via 'npm run db:studio' if you want to merge them.`
        );
        blockedByHistory++;
      }
    } catch (e) {
      console.error(`[error] "${exercise.name}": ${(e as Error).message}`);
      stillUnmatched++;
    }
  }

  console.log("\n--- Rename summary ---");
  console.log(`Renamed:              ${renamed}`);
  console.log(`Merged away (no history): ${mergedAway}`);
  console.log(`Blocked by history:    ${blockedByHistory}`);
  console.log(`Still unmatched:       ${stillUnmatched}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
