// Second-pass fill: for every exercise whose image is either missing or was
// only a hand-picked semantic stand-in (fill-picture-substitutes.ts) — i.e.
// externalId is null — searches ExerciseDB v1's much broader, classic-lift-
// heavy free catalog (oss.exercisedb.dev, same character model as v2, no key
// needed) for a genuinely correctly-named match, using a curated list of
// synonym queries per exercise on top of the usual strip-parens/expand-
// abbreviation variants. Only overwrites the current image if it finds a
// confident (score >= 0.5) match to the *correct* exercise, not another
// stand-in.
//
// Run with: npm run fill:from-v1

import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { searchV1ByName, V1ExerciseResult } from "../src/services/exerciseDbV1.service";
import { matchExerciseNames } from "../src/services/exerciseNameMatch";

const prisma = new PrismaClient();
const DELAY_MS = 1500; // this free, unauthenticated tier rate-limits hard — see exerciseDbV1.service.ts's own retry/backoff too
const THRESHOLD = 0.5;

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function stripParenthetical(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*$/, "").trim();
}

// Extra phrasing this specific library's own naming doesn't produce on its
// own (abbreviations, "machine"-style names, classic lift phrasing) — tried
// in addition to the exercise's own name and its parenthetical-stripped form.
const SYNONYMS: Record<string, string[]> = {
  "Ab Wheel Rollout": ["ab wheel rollout", "ab roller"],
  "Barbell Curl": ["barbell curl", "standing barbell curl"],
  "Barbell Row": ["barbell bent over row", "bent over barbell row"],
  "Cable row (very wide grip vikings)": ["wide grip seated cable row", "seated cable row"],
  "Chest press machine": ["chest press machine", "machine chest press", "lever chest press"],
  "Close grip bench": ["close grip barbell bench press", "close grip bench press"],
  "DB flat press": ["dumbbell bench press", "flat dumbbell press"],
  Deadlift: ["barbell deadlift", "conventional deadlift"],
  Dip: ["chest dip", "triceps dip", "parallel bar dip"],
  "Dumbbell Curl": ["dumbbell curl", "standing dumbbell curl"],
  "Dumbbell Row": ["one arm dumbbell row", "dumbbell row"],
  "Face Pull": ["cable face pull", "rope face pull"],
  Forearms: ["wrist curl", "forearm exercise"],
  "Front Squat": ["barbell front squat", "front squat"],
  "Hip Thrust": ["barbell hip thrust"],
  "Lat Pulldown": ["lat pulldown", "wide grip lat pulldown", "cable lat pulldown"],
  "Leg Curl": ["lying leg curl", "seated leg curl", "leg curl machine"],
  "Leg Extension": ["leg extension machine", "leg extension"],
  "Leg Press": ["leg press machine", "sled leg press", "leg press"],
  "Normal bench": ["barbell bench press", "flat bench press"],
  "Oblique work": ["oblique crunch", "side bend"],
  OHP: ["military press", "standing barbell overhead press", "barbell overhead press"],
  "Overhand triceps cable": ["cable triceps pushdown", "triceps pushdown"],
  "Overhead Press": ["military press", "standing barbell overhead press", "barbell overhead press"],
  "Paused bench (3-2-0 tempo)": ["barbell bench press", "flat bench press"],
  Plank: ["plank", "front plank"],
  "Cable Crunch": ["cable crunch", "kneeling cable crunch"],
  "Seated Cable Row": ["seated cable row", "seated wide grip row"],
  "Seated DB curl": ["seated dumbbell curl"],
  "Side Plank": ["side plank"],
  "Skull Crusher": ["ez bar skull crusher", "lying triceps extension"],
  "Squat (heavy)": ["barbell squat", "back squat"],
  "Squat (light)": ["barbell squat", "back squat"],
  "Triceps Pushdown": ["cable triceps pushdown", "rope pushdown"],
  "Wall Sit": ["wall sit"],
  "Weighted dips": ["weighted dip", "chest dip"],
  "Weighted pull-ups": ["weighted pull up", "pull up"],
};

function buildQueries(name: string): string[] {
  const queries = new Set<string>();
  queries.add(name);
  queries.add(stripParenthetical(name));
  for (const syn of SYNONYMS[name] ?? []) queries.add(syn);
  return [...queries].filter(Boolean);
}

async function main() {
  const candidates = await prisma.exercise.findMany({ where: { externalId: null } });
  console.log(`Checking ${candidates.length} exercise(s) against ExerciseDB v1...\n`);

  let updated = 0;
  let stillNoGoodMatch = 0;

  for (const exercise of candidates) {
    let best: V1ExerciseResult | null = null;
    let bestScore = 0;

    for (const query of buildQueries(exercise.name)) {
      try {
        const results = await searchV1ByName(query);
        for (const result of results) {
          const { score } = matchExerciseNames(query, result.name);
          if (score > bestScore) {
            best = result;
            bestScore = score;
          }
        }
      } catch (e) {
        console.error(`  [error searching "${query}"]: ${(e as Error).message}`);
      }
      await sleep(DELAY_MS);
    }

    if (best && bestScore >= THRESHOLD) {
      await prisma.exercise.update({
        where: { id: exercise.id },
        data: { demoImageUrl: best.gifUrl, lastSynced: new Date() },
      });
      console.log(`[updated ${bestScore.toFixed(2)}] "${exercise.name}" <- v1 "${best.name}"`);
      updated++;
    } else {
      console.warn(
        `[no confident v1 match] "${exercise.name}"${best ? ` — best was "${best.name}" (${bestScore.toFixed(2)})` : ""}`
      );
      stillNoGoodMatch++;
    }
  }

  console.log("\n--- v1 fill summary ---");
  console.log(`Updated with a real match: ${updated}`);
  console.log(`Still no confident match:  ${stillNoGoodMatch}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
