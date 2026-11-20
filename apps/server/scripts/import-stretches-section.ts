// One-off: pulls every warm-up/stretch move (dynamic and static) that has a
// real match in hasaneyldrm/exercises-dataset into a new "stretches" library
// section — a muscleGroups tag deliberately NOT part of the shared
// MUSCLE_GROUPS vocabulary (apps/web/src/lib/exerciseOptions.ts), since that
// list also drives muscle-recovery soreness and program generation, where
// treating "stretches" as a trainable muscle would be wrong.
//
// Run with: npx tsx scripts/import-stretches-section.ts
//
// Safe to re-run: a record already imported (matched by gymvisualId) is
// skipped rather than duplicated.

import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { mapEquipment } from "../src/services/exerciseDbTaxonomy";
import { DATASET_CACHE_DIR } from "./fetch-exercise-dataset";

const prisma = new PrismaClient();
const MEDIA_DEST_ROOT = path.resolve(__dirname, "../media/exercises");

interface DatasetRecord {
  id: string;
  name: string;
  equipment: string;
  image: string;
  gif_url: string;
  attribution: string;
}

// Exact (lowercase) dataset names for dynamic warm-up/mobility moves that
// have no "stretch" in their name but are still warm-up material — picked by
// hand after reviewing every bodyweight entry in the dataset. Deliberately
// excludes pure strength/calisthenics (push-ups, pull-ups, crunches, planks)
// and high-intensity cardio conditioning (burpees, mountain climbers, sprints)
// — this section is for what you'd do before/after lifting, not during.
const DYNAMIC_WARMUP_NAMES = new Set([
  "ankle circles",
  "wrist circles",
  "arms apart circular toe touch (male)",
  "hands clasped circular toe touch (male)",
  "hands reversed clasped circular toe touch (male)",
  "basic toe touch (male)",
  "two toe touch (male)",
  "side-to-side toe touch (male)",
  "crab twist toe touch",
  "walking high knees lunge",
  "walking lunge",
  "high knee against wall",
  "inchworm",
  "inchworm v. 2",
  "back and forth step",
  "monster walk",
  "glute bridge march",
  "march sit (wall)",
  "swing 360",
  "pelvic tilt",
  "pelvic tilt into bridge",
  "standing pelvic tilt",
  "posterior step to overhead reach",
  "squat to overhead reach",
  "squat to overhead reach with twist",
  "spine twist",
  "hug keens to chest",
  "cocoons",
  "butterfly yoga pose",
  "seated wide angle pose sequence",
]);

function loadDataset(): DatasetRecord[] {
  const jsonPath = path.join(DATASET_CACHE_DIR, "data", "exercises.json");
  if (!fs.existsSync(jsonPath)) {
    throw new Error(`Dataset not found at ${jsonPath}. Run \`npm run fetch:exercise-dataset\` first.`);
  }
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
  const dataset = loadDataset();
  const matches = dataset.filter(
    (r) => r.name.toLowerCase().includes("stretch") || DYNAMIC_WARMUP_NAMES.has(r.name.toLowerCase())
  );
  console.log(`Found ${matches.length} matching dataset records (stretch-named + curated dynamic warm-ups).`);

  const existing = await prisma.exercise.findMany({ select: { id: true, name: true, gymvisualId: true } });
  const byGymvisualId = new Set(existing.filter((e) => e.gymvisualId).map((e) => e.gymvisualId));
  const byLowerName = new Set(existing.map((e) => e.name.toLowerCase()));

  let created = 0;
  let skippedExisting = 0;
  const failures: { name: string; error: string }[] = [];

  for (const record of matches) {
    try {
      if (byGymvisualId.has(record.id)) {
        skippedExisting++;
        continue;
      }
      const name = titleCase(record.name);
      if (byLowerName.has(name.toLowerCase())) {
        skippedExisting++;
        continue;
      }

      const { gifPath, thumbPath } = copyMedia(record);
      const isHeldStretch = /stretch|pose/.test(record.name.toLowerCase());

      await prisma.exercise.create({
        data: {
          name,
          category: "accessory",
          muscleGroups: JSON.stringify(["stretches"]),
          equipment: mapEquipment(record.equipment),
          isTimed: isHeldStretch,
          isCustom: false,
          gymvisualId: record.id,
          mediaSource: "gymvisual",
          mediaLicense: record.attribution,
          gifPath,
          thumbPath,
        },
      });
      byLowerName.add(name.toLowerCase());
      created++;
      console.log(`[created] "${name}"`);
    } catch (e) {
      failures.push({ name: record.name, error: (e as Error).message });
    }
  }

  console.log("\n--- Import summary ---");
  console.log(`Matched dataset records:  ${matches.length}`);
  console.log(`Created new row:          ${created}`);
  console.log(`Skipped (already in DB):  ${skippedExisting}`);
  console.log(`Failed:                   ${failures.length}`);
  if (failures.length > 0) {
    console.log("\nFailures:");
    for (const f of failures) console.log(`  - "${f.name}": ${f.error}`);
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
