// One-off: pulls exercises from ExerciseDB for a curated set of body parts
// (apps/server/src/services/exerciseDbTaxonomy.ts's IMPORT_BODY_PARTS) and
// creates new library entries for anything not already present, with
// category/equipment/muscle group mapped from the API's taxonomy onto ours.
//
// Run with: npm run import:exercises
//
// Safe to re-run: an ExerciseDB exercise already present (matched by
// externalId, or by an existing exercise sharing its name) is skipped rather
// than duplicated; if that existing row has no image yet, this backfills it.

import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import {
  assertExerciseMediaConfigured,
  ExerciseDbFullItem,
  listExercisesByBodyPart,
} from "../src/services/exerciseMedia.service";
import { IMPORT_BODY_PARTS, inferCategory, mapEquipment, mapMuscle } from "../src/services/exerciseDbTaxonomy";

const prisma = new PrismaClient();
const DELAY_BETWEEN_REQUESTS_MS = 400;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  assertExerciseMediaConfigured();

  const existing = await prisma.exercise.findMany();
  const byExternalId = new Map(existing.filter((e) => e.externalId).map((e) => [e.externalId as string, e]));
  const byLowerName = new Map(existing.map((e) => [e.name.toLowerCase(), e]));
  const usedThisRun = new Set(byLowerName.keys());

  const uniqueApiExercises = new Map<string, ExerciseDbFullItem>();

  for (const bodyPart of IMPORT_BODY_PARTS) {
    console.log(`Fetching "${bodyPart}"...`);
    let after: string | undefined;
    let pageCount = 0;
    do {
      const page = await listExercisesByBodyPart(bodyPart, after);
      for (const item of page.items) {
        if (item.externalId) uniqueApiExercises.set(item.externalId, item);
      }
      after = page.hasNextPage && page.nextCursor ? page.nextCursor : undefined;
      pageCount++;
      await sleep(DELAY_BETWEEN_REQUESTS_MS);
    } while (after && pageCount < 20); // hard stop per body part, just in case
    console.log(`  ${uniqueApiExercises.size} unique exercise(s) collected so far.`);
  }

  console.log(`\nFetched ${uniqueApiExercises.size} unique exercises across ${IMPORT_BODY_PARTS.length} body part(s).\n`);

  let created = 0;
  let backfilled = 0;
  let skipped = 0;

  for (const item of uniqueApiExercises.values()) {
    const name = item.name.trim();
    if (!name) continue;

    const existingByExternalId = item.externalId ? byExternalId.get(item.externalId) : undefined;
    const existingByName = byLowerName.get(name.toLowerCase());
    const matchedExisting = existingByExternalId ?? existingByName;

    if (matchedExisting) {
      if (!matchedExisting.demoImageUrl && !matchedExisting.externalId && item.demoImageUrl) {
        await prisma.exercise.update({
          where: { id: matchedExisting.id },
          data: { externalId: item.externalId, demoImageUrl: item.demoImageUrl, lastSynced: new Date() },
        });
        console.log(`[backfilled] "${matchedExisting.name}" now has a demo image.`);
        backfilled++;
      } else {
        skipped++;
      }
      continue;
    }

    if (usedThisRun.has(name.toLowerCase())) {
      skipped++;
      continue;
    }

    const muscleGroup = item.targetMuscles.map(mapMuscle).find((m) => m !== null) ?? null;

    await prisma.exercise.create({
      data: {
        name,
        category: inferCategory(name),
        muscleGroups: JSON.stringify(muscleGroup ? [muscleGroup] : []),
        equipment: mapEquipment(item.equipments[0]),
        isTimed: false,
        externalId: item.externalId,
        demoImageUrl: item.demoImageUrl,
        lastSynced: new Date(),
        isCustom: false,
      },
    });
    usedThisRun.add(name.toLowerCase());
    console.log(`[created] "${name}"`);
    created++;
  }

  console.log("\n--- Import summary ---");
  console.log(`Created:    ${created}`);
  console.log(`Backfilled: ${backfilled}`);
  console.log(`Skipped (already present): ${skipped}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
