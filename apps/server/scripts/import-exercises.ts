// Idempotent import of hasaneyldrm/exercises-dataset (1,324 exercises, each
// with a GIF, 180x180 thumbnail, muscle data in 10 languages, and
// instructions) into our Exercise table + local media folder.
//
// Run with: npm run import:exercises:dataset  (or `npm run setup:exercises`
// to fetch the dataset first, then import).
//
// Safe to re-run: a dataset record already imported (found by gymvisualId)
// is re-upserted in place rather than duplicated. Matching against exercises
// that existed before this script ever ran uses normalized-name equality
// first, then the same fuzzy word-overlap matcher the ExerciseDB sync
// already trusts (exerciseNameMatch.ts, 0.6 threshold). A match is a full
// overwrite, not an enrichment: name/category/muscleGroups/equipment are
// replaced with the dataset's values, and any old picture (`imageUrl` or a
// hotlinked `demoImageUrl`) is cleared so the new local gifPath/thumbPath is
// the only picture left.

import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { matchExerciseNames, normalizeExerciseName, CONFIDENCE_THRESHOLD } from "../src/services/exerciseNameMatch";
import { inferCategory, mapEquipment, mapGymvisualMuscle } from "../src/services/exerciseDbTaxonomy";
import { DATASET_CACHE_DIR } from "./fetch-exercise-dataset";

const prisma = new PrismaClient();

const DATASET_DIR = process.env.EXERCISES_DATASET_DIR ?? DATASET_CACHE_DIR;
const MEDIA_DEST_ROOT = path.resolve(__dirname, "../media/exercises");

interface DatasetRecord {
  id: string;
  name: string;
  body_part: string;
  equipment: string;
  instructions: { en: string; [lang: string]: string };
  instruction_steps: { en: string[]; [lang: string]: string[] };
  muscle_group: string;
  secondary_muscles: string[];
  target: string;
  media_id: string;
  image: string; // "images/0001-2gPfomN.jpg"
  gif_url: string; // "videos/0001-2gPfomN.gif"
  attribution: string;
}

function loadDataset(): DatasetRecord[] {
  const jsonPath = path.join(DATASET_DIR, "data", "exercises.json");
  if (!fs.existsSync(jsonPath)) {
    throw new Error(
      `Dataset not found at ${jsonPath}. Run \`npm run setup:exercises\` first (fetches the dataset, then imports), ` +
        `or set EXERCISES_DATASET_DIR to a folder already containing data/exercises.json.`
    );
  }
  return JSON.parse(fs.readFileSync(jsonPath, "utf-8"));
}

// Copies the dataset's image+gif for one record into our own served media
// folder, preserving the dataset's filename (e.g. "0283-soIB2rj.jpg") so
// gifPath/thumbPath are stable and traceable back to the source record.
function copyMedia(record: DatasetRecord): { gifPath: string; thumbPath: string } {
  const imgSrc = path.join(DATASET_DIR, record.image);
  const gifSrc = path.join(DATASET_DIR, record.gif_url);
  const imgDestRel = record.image; // "images/0283-soIB2rj.jpg"
  const gifDestRel = record.gif_url; // "videos/0283-soIB2rj.gif"
  const imgDest = path.join(MEDIA_DEST_ROOT, imgDestRel);
  const gifDest = path.join(MEDIA_DEST_ROOT, gifDestRel);

  fs.mkdirSync(path.dirname(imgDest), { recursive: true });
  fs.mkdirSync(path.dirname(gifDest), { recursive: true });
  fs.copyFileSync(imgSrc, imgDest);
  fs.copyFileSync(gifSrc, gifDest);

  return {
    thumbPath: `/api/media/exercises/${imgDestRel.replace(/\\/g, "/")}`,
    gifPath: `/api/media/exercises/${gifDestRel.replace(/\\/g, "/")}`,
  };
}

function dedupe(values: string[]): string[] {
  return [...new Set(values.map((v) => v.trim()).filter(Boolean))];
}

// The dataset's `name` field is lowercase for every one of its 1,324 records
// (e.g. "diamond push-up") — title-casing each word before storing keeps
// display names consistent with how exercises were named before this import
// (e.g. "Diamond Push-up").
function titleCase(name: string): string {
  return name.replace(/\w+/g, (word) => word.charAt(0).toUpperCase() + word.slice(1));
}

async function main() {
  const dataset = loadDataset();
  console.log(`Loaded ${dataset.length} exercise records from ${DATASET_DIR}`);

  const existing = await prisma.exercise.findMany();
  const byGymvisualId = new Map(existing.filter((e) => e.gymvisualId).map((e) => [e.gymvisualId as string, e]));
  // Pool of rows eligible to be claimed by a NOT-yet-imported dataset record
  // via name matching — excludes rows already linked to some dataset id
  // (whether from a previous run or claimed earlier in this same loop), so
  // two dataset records never collide onto the same existing row (the
  // dataset has 6 internal name duplicates with different ids).
  const unclaimedByNorm = new Map<string, (typeof existing)[number][]>();
  for (const e of existing) {
    if (e.gymvisualId) continue;
    const key = normalizeExerciseName(e.name);
    if (!unclaimedByNorm.has(key)) unclaimedByNorm.set(key, []);
    unclaimedByNorm.get(key)!.push(e);
  }
  function unclaim(row: (typeof existing)[number]) {
    const key = normalizeExerciseName(row.name);
    const bucket = unclaimedByNorm.get(key);
    if (bucket) unclaimedByNorm.set(key, bucket.filter((r) => r.id !== row.id));
  }
  function allUnclaimed(): (typeof existing)[number][] {
    return [...unclaimedByNorm.values()].flat();
  }

  let created = 0;
  let matched = 0;
  let skipped = 0;
  const failures: { name: string; id: string; error: string }[] = [];

  for (const record of dataset) {
    try {
      const primaryMuscles = dedupe([record.target]);
      const secondaryMuscles = dedupe([record.muscle_group, ...record.secondary_muscles]);
      // fr/es translations come straight from the dataset; it doesn't cover
      // every language (no de/ar at all) — those just fall back to English
      // client-side when missing, see ExerciseDetail.tsx.
      const instructions = JSON.stringify({ en: record.instructions.en, fr: record.instructions.fr, es: record.instructions.es });
      const instructionSteps = JSON.stringify({
        en: record.instruction_steps.en,
        fr: record.instruction_steps.fr,
        es: record.instruction_steps.es,
      });
      const { gifPath, thumbPath } = copyMedia(record);
      const mappedMuscles = dedupe(
        [record.target, record.muscle_group, ...record.secondary_muscles]
          .map((m) => mapGymvisualMuscle(m))
          .filter((m): m is string => !!m)
      );
      // Same mapping, scoped to just the primary target — muscle-recovery
      // soreness reads this instead of `muscleGroups` so a secondary-only
      // hit (e.g. triceps on a bench press) doesn't mark that muscle sore.
      const mappedPrimaryMuscles = dedupe([record.target].map((m) => mapGymvisualMuscle(m)).filter((m): m is string => !!m));

      // Per explicit request: a dataset exercise fully replaces the matching
      // existing row — name/category/muscleGroups/equipment included, not
      // just the new enrichment fields — and any old picture (uploaded
      // `imageUrl` or a hotlinked ExerciseDB `demoImageUrl`) is cleared so
      // the new locally-served thumbnail/gif is the only picture left.
      const commonUpdate = {
        name: titleCase(record.name),
        category: inferCategory(record.name),
        muscleGroups: JSON.stringify(mappedMuscles),
        primaryMuscleGroups: JSON.stringify(mappedPrimaryMuscles),
        equipment: mapEquipment(record.equipment),
        gymvisualId: record.id,
        mediaSource: "gymvisual",
        mediaLicense: record.attribution,
        gifPath,
        thumbPath,
        primaryMuscles: JSON.stringify(primaryMuscles),
        secondaryMuscles: JSON.stringify(secondaryMuscles),
        instructions,
        instructionSteps,
        imageUrl: null,
        demoImageUrl: null,
      };

      const alreadyImported = byGymvisualId.get(record.id);
      if (alreadyImported) {
        await prisma.exercise.update({ where: { id: alreadyImported.id }, data: commonUpdate });
        skipped++;
        continue;
      }

      // Not imported before — try to link onto a pre-existing hand-authored
      // exercise by name (exact normalized match first, then fuzzy) rather
      // than creating a duplicate row.
      const normName = normalizeExerciseName(record.name);
      let linkTarget = unclaimedByNorm.get(normName)?.[0];

      if (!linkTarget) {
        let best: { row: (typeof existing)[number]; score: number } | null = null;
        for (const candidate of allUnclaimed()) {
          const { score } = matchExerciseNames(record.name, candidate.name);
          if (score >= CONFIDENCE_THRESHOLD && (!best || score > best.score)) best = { row: candidate, score };
        }
        linkTarget = best?.row;
      }

      if (linkTarget) {
        await prisma.exercise.update({ where: { id: linkTarget.id }, data: commonUpdate });
        unclaim(linkTarget);
        byGymvisualId.set(record.id, linkTarget);
        matched++;
        console.log(`[matched]  "${record.name}" -> existing "${linkTarget.name}"`);
        continue;
      }

      const createdRow = await prisma.exercise.create({
        data: {
          isTimed: false,
          isCustom: false,
          ...commonUpdate,
        },
      });
      byGymvisualId.set(record.id, createdRow);
      created++;
    } catch (e) {
      failures.push({ name: record.name, id: record.id, error: (e as Error).message });
    }
  }

  const unmatchedOurs = allUnclaimed().map((r) => r.name).sort();

  console.log("\n--- Import summary ---");
  console.log(`Dataset records:         ${dataset.length}`);
  console.log(`Matched to existing row: ${matched}`);
  console.log(`Created new row:         ${created}`);
  console.log(`Skipped (already imported, re-upserted in place): ${skipped}`);
  console.log(`Failed:                  ${failures.length}`);
  console.log(`\nOur exercises never matched to any dataset record (${unmatchedOurs.length}):`);
  for (const name of unmatchedOurs) console.log(`  - ${name}`);
  if (failures.length > 0) {
    console.log(`\nFailures:`);
    for (const f of failures) console.log(`  - [${f.id}] "${f.name}": ${f.error}`);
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
