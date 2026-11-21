// Second follow-up round on the Stretches section:
// 1. "Weighted Stretch Lunge" is a lunge, not a held stretch — move it to
//    the dynamic group (isTimed: false).
// 2. Drop whatever's still not favorited since the last cleanup pass.
// 3. Add dumbbell mobility moves for wrist rotation, rear/lateral delt,
//    triceps, biceps — these already exist in the main library under their
//    real muscle group (as real lifts), so this deliberately creates a
//    SEPARATE row per move just for this section rather than re-tagging the
//    existing one (which would wrongly pull it out of normal shoulder/arm
//    recovery tracking). Idempotent via gymvisualId, not name, since the
//    name colliding with the main-library row is expected here.
//
// Run with: npx tsx scripts/curate-stretches-section-2.ts

import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { mapEquipment } from "../src/services/exerciseDbTaxonomy";
import { DATASET_CACHE_DIR } from "./fetch-exercise-dataset";

const prisma = new PrismaClient();
const MEDIA_DEST_ROOT = path.resolve(__dirname, "../media/exercises");

// Exact (lowercase) dataset names → deliberately duplicated into this section.
const EXTRA_DUMBBELL_MOVES = [
  "dumbbell lying pronation",
  "dumbbell lying supination",
  "dumbbell rear delt raise",
  "dumbbell lateral raise",
  "dumbbell standing triceps extension",
  "dumbbell standing biceps curl",
];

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
  // --- 1. Move "Weighted Stretch Lunge" to the dynamic group ---
  const lunge = await prisma.exercise.findFirst({ where: { name: { equals: "Weighted Stretch Lunge", mode: "insensitive" } } });
  if (lunge) {
    await prisma.exercise.update({ where: { id: lunge.id }, data: { isTimed: false } });
    console.log('Moved "Weighted Stretch Lunge" to dynamic warm-ups.');
  } else {
    console.log('"Weighted Stretch Lunge" not found — skipped.');
  }

  // --- 2. Delete whatever's still not favorited ---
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

  // --- 3. Add the extra dumbbell mobility moves ---
  const dataset = loadDataset();
  const byName = new Map(dataset.map((r) => [r.name.toLowerCase(), r]));
  // Scoped to rows ALREADY tagged "stretches" — these dataset ids are
  // expected to collide with the main-library row of the same real lift
  // (that's the whole point: a deliberate second copy just for this
  // section), so a global gymvisualId lookup would wrongly match that
  // pre-existing row and skip creating the copy.
  const existingGymvisualIds = new Set(
    (
      await prisma.exercise.findMany({
        where: { muscleGroups: { contains: "stretches" }, gymvisualId: { not: null } },
        select: { gymvisualId: true },
      })
    ).map((e) => e.gymvisualId)
  );

  let created = 0;
  for (const moveName of EXTRA_DUMBBELL_MOVES) {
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
    await prisma.exercise.create({
      data: {
        name: titleCase(record.name),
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
    console.log(`[created] "${titleCase(record.name)}"`);
  }
  console.log(`Created ${created} new dumbbell mobility exercises.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
