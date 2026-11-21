// Third follow-up round on the Stretches section:
// 1. Add non-lying wrist/forearm moves (the last round's wrist additions
//    were both "lying" — these are standing/seated).
// 2. Drop whatever's still not favorited since the last cleanup pass.
// 3. Prefix every stretches-section exercise whose name contains "Dumbbell"
//    or "Cable" with "Light" — these are deliberate duplicates of a
//    main-library lift (same reasoning as round 2's dumbbell additions),
//    and sharing the exact same name as that lift reads as a bug rather
//    than an intentional lighter/mobility-focused copy.
//
// Run with: npx tsx scripts/curate-stretches-section-3.ts

import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { mapEquipment } from "../src/services/exerciseDbTaxonomy";
import { DATASET_CACHE_DIR } from "./fetch-exercise-dataset";

const prisma = new PrismaClient();
const MEDIA_DEST_ROOT = path.resolve(__dirname, "../media/exercises");

// Exact (lowercase) dataset names — non-lying wrist/forearm moves.
const EXTRA_WRIST_MOVES = ["cable standing back wrist curl", "dumbbell seated neutral wrist curl"];

interface DatasetRecord {
  id: string;
  name: string;
  equipment: string;
  image: string;
  gif_url: string;
  attribution: string;
}

function loadDataset(): DatasetRecord[] {
  return JSON.parse(fs.readFileSync(path.join(DATASET_CACHE_DIR, "data", "exercises.json"), "utf-8"));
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
  // --- 1. Delete whatever's still not favorited ---
  const stretches = await prisma.exercise.findMany({
    where: { muscleGroups: { contains: "stretches" } },
    include: { favoritedBy: true },
  });
  const toDelete = stretches.filter((e) => e.favoritedBy.length === 0);
  const ids = toDelete.map((e) => e.id);
  if (ids.length) {
    const [entryRefs, tmRefs, restRefs, slotRefs] = await Promise.all([
      prisma.workoutExerciseEntry.count({ where: { exerciseId: { in: ids } } }),
      prisma.trainingMax.count({ where: { exerciseId: { in: ids } } }),
      prisma.exerciseRestDefault.count({ where: { exerciseId: { in: ids } } }),
      prisma.programExerciseSlot.count({ where: { exerciseId: { in: ids } } }),
    ]);
    if (entryRefs || tmRefs || restRefs || slotRefs) {
      throw new Error(
        `Refusing to delete — some of these ${ids.length} rows are actually referenced ` +
          `(entries:${entryRefs} tm:${tmRefs} rest:${restRefs} slots:${slotRefs}).`
      );
    }
    const { count } = await prisma.exercise.deleteMany({ where: { id: { in: ids } } });
    console.log(`Deleted ${count} non-favorited stretches exercises:`, toDelete.map((e) => e.name));
  } else {
    console.log("Nothing non-favorited to delete.");
  }

  // --- 2. Add the non-lying wrist/forearm moves, named "Light ..." from the start ---
  const dataset = loadDataset();
  const byName = new Map(dataset.map((r) => [r.name.toLowerCase(), r]));
  const existingGymvisualIds = new Set(
    (
      await prisma.exercise.findMany({
        where: { muscleGroups: { contains: "stretches" }, gymvisualId: { not: null } },
        select: { gymvisualId: true },
      })
    ).map((e) => e.gymvisualId)
  );

  let created = 0;
  for (const moveName of EXTRA_WRIST_MOVES) {
    const record = byName.get(moveName);
    if (!record) {
      console.log(`[not found in dataset] "${moveName}"`);
      continue;
    }
    if (existingGymvisualIds.has(record.id)) {
      console.log(`[already added] "${titleCase(record.name)}"`);
      continue;
    }
    const { gifPath, thumbPath } = copyMedia(record);
    const name = `Light ${titleCase(record.name)}`;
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
  console.log(`Created ${created} new wrist/forearm exercises.`);

  // --- 3. Prefix every surviving Dumbbell/Cable stretches exercise with "Light" ---
  const survivors = await prisma.exercise.findMany({ where: { muscleGroups: { contains: "stretches" } } });
  let renamed = 0;
  for (const ex of survivors) {
    if (ex.name.startsWith("Light ")) continue;
    if (!/dumbbell|cable/i.test(ex.name)) continue;
    const newName = `Light ${ex.name}`;
    await prisma.exercise.update({ where: { id: ex.id }, data: { name: newName } });
    console.log(`[renamed] "${ex.name}" -> "${newName}"`);
    renamed++;
  }
  console.log(`Renamed ${renamed} exercises to "Light ..." so they read as distinct from the main-library lift.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
