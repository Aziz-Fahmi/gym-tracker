// One-off follow-up to import-stretches-section.ts: the lifter hand-picked
// (favorited) the ones worth keeping and asked to drop the rest, plus a few
// cable/dumbbell rotator-cuff moves that have no real match in either source
// when searched by the word "stretch" alone but are still the real thing.
//
// Run with: npx tsx scripts/curate-stretches-section.ts

import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { mapEquipment } from "../src/services/exerciseDbTaxonomy";
import { DATASET_CACHE_DIR } from "./fetch-exercise-dataset";

const prisma = new PrismaClient();
const MEDIA_DEST_ROOT = path.resolve(__dirname, "../media/exercises");

// Exact (lowercase) dataset names for cable/dumbbell rotator-cuff/shoulder-
// rotation moves — no "stretch" in the name, but still warm-up/mobility
// material for the shoulder, same section as everything else here.
const ROTATOR_CUFF_NAMES = new Set([
  "cable seated shoulder internal rotation",
  "cable standing shoulder external rotation",
  "dumbbell upright shoulder external rotation",
]);

interface DatasetRecord {
  id: string;
  name: string;
  equipment: string;
  image: string;
  gif_url: string;
  attribution: string;
}

function loadDataset(): DatasetRecord[] {
  const jsonPath = path.join(DATASET_CACHE_DIR, "data", "exercises.json");
  return JSON.parse(fs.readFileSync(jsonPath, "utf-8"));
}

function titleCase(name: string): string {
  return name.replace(/\w+/g, (word) => word.charAt(0).toUpperCase() + word.slice(1));
}

function copyMedia(record: DatasetRecord): { gifPath: string; thumbPath: string } {
  const imgSrc = path.join(DATASET_CACHE_DIR, record.image);
  const gifSrc = path.join(DATASET_CACHE_DIR, record.gif_url);
  const imgDest = path.join(MEDIA_DEST_ROOT, record.image);
  const gifDest = path.join(MEDIA_DEST_ROOT, record.gif_url);
  fs.mkdirSync(path.dirname(imgDest), { recursive: true });
  fs.mkdirSync(path.dirname(gifDest), { recursive: true });
  if (!fs.existsSync(imgDest)) fs.copyFileSync(imgSrc, imgDest);
  if (!fs.existsSync(gifDest)) fs.copyFileSync(gifSrc, gifDest);
  return {
    thumbPath: `/api/media/exercises/${record.image}`,
    gifPath: `/api/media/exercises/${record.gif_url}`,
  };
}

async function main() {
  // --- 1. Delete every "stretches" exercise the lifter didn't favorite ---
  const stretches = await prisma.exercise.findMany({
    where: { muscleGroups: { contains: "stretches" } },
    include: { favoritedBy: true },
  });
  const toDelete = stretches.filter((e) => e.favoritedBy.length === 0);
  const ids = toDelete.map((e) => e.id);

  const [entryRefs, tmRefs, restRefs, slotRefs] = await Promise.all([
    prisma.workoutExerciseEntry.count({ where: { exerciseId: { in: ids } } }),
    prisma.trainingMax.count({ where: { exerciseId: { in: ids } } }),
    prisma.exerciseRestDefault.count({ where: { exerciseId: { in: ids } } }),
    prisma.programExerciseSlot.count({ where: { exerciseId: { in: ids } } }),
  ]);
  if (entryRefs || tmRefs || restRefs || slotRefs) {
    throw new Error(
      `Refusing to delete — some of these ${ids.length} rows are actually referenced ` +
        `(entries:${entryRefs} tm:${tmRefs} rest:${restRefs} slots:${slotRefs}). Investigate before re-running.`
    );
  }
  const { count: deletedCount } = await prisma.exercise.deleteMany({ where: { id: { in: ids } } });
  console.log(`Deleted ${deletedCount} non-favorited stretches exercises (kept ${stretches.length - toDelete.length} favorited).`);

  // --- 2. Add the cable/dumbbell rotator-cuff moves ---
  const dataset = loadDataset();
  const matches = dataset.filter((r) => ROTATOR_CUFF_NAMES.has(r.name.toLowerCase()));
  const existing = await prisma.exercise.findMany({ select: { name: true, gymvisualId: true } });
  const byGymvisualId = new Set(existing.filter((e) => e.gymvisualId).map((e) => e.gymvisualId));
  const byLowerName = new Set(existing.map((e) => e.name.toLowerCase()));

  let created = 0;
  for (const record of matches) {
    if (byGymvisualId.has(record.id)) continue;
    const name = titleCase(record.name);
    if (byLowerName.has(name.toLowerCase())) continue;
    const { gifPath, thumbPath } = copyMedia(record);
    await prisma.exercise.create({
      data: {
        name,
        category: "accessory",
        muscleGroups: JSON.stringify(["stretches"]),
        equipment: mapEquipment(record.equipment),
        isTimed: false,
        isCustom: false,
        gymvisualId: record.id,
        mediaSource: "gymvisual",
        mediaLicense: record.attribution,
        gifPath,
        thumbPath,
      },
    });
    created++;
    console.log(`[created] "${name}"`);
  }
  console.log(`Created ${created} new rotator-cuff exercises (matched ${matches.length}).`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
