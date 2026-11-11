// One-off DEV-ONLY demo seeder — generates a fully-logged, closed "Block 2"
// continuing from the real Block 1's maxes, so Block Health's summary card
// and RIR row have real data to preview without actually training it.
// Block 1 itself is untouched (it stays open with the user's real partial
// data).
//
// Deliberately engineered so the new features have something to show:
//   - Squat misses its work/top set in weeks 3-4 → 2-week miss streak →
//     the stall banner + red lift status.
//   - OHP logs noticeably harder RIR than prescribed from week 2 on (still
//     hits the reps) → amber/red chips in the RIR row without ever
//     counting as a missed set.
//   - Bench, Deadlift, and every accessory logged clean as prescribed.
//
// Run with: DATABASE_URL=... npx tsx scripts/seed-demo-block2.ts            (dry run)
//           DATABASE_URL=... npx tsx scripts/seed-demo-block2.ts --apply
import "dotenv/config";
import { randomUUID } from "crypto";
import { PrismaClient } from "@prisma/client";
import { generateBlock, halfToKg } from "@gym-tracker/shared";

const prisma = new PrismaClient();

const USER_ID = "cmu342220000011j54wdbdqv3";
const SQUAT_NAME = "Barbell Full Squat";
const OHP_NAME = "Barbell Standing Wide Military Press";

function repsFor(exerciseName: string, groupKey: string, weekNumber: number, prescribedReps: number): number {
  if (exerciseName === SQUAT_NAME && (groupKey === "work" || groupKey === "top") && weekNumber >= 3) {
    return Math.max(1, prescribedReps - 2);
  }
  return prescribedReps;
}

function rirFor(exerciseName: string, weekNumber: number, prescribedRir: number | null): number | null {
  if (prescribedRir == null) return null;
  if (exerciseName === OHP_NAME && weekNumber >= 2) return Math.max(0, prescribedRir - 2);
  return prescribedRir;
}

async function main() {
  const apply = process.argv.includes("--apply");

  const block1 = await prisma.powerSplitBlock.findFirst({ where: { userId: USER_ID }, orderBy: { blockNumber: "desc" } });
  if (!block1) throw new Error("No existing block found for user");

  const plates = JSON.parse(block1.plates);
  const prevMaxes = JSON.parse(block1.maxes);
  const maxes = {
    benchHalf: prevMaxes.benchHalf + 5, // +2.5kg
    squatHalf: prevMaxes.squatHalf + 10, // +5kg
    deadliftHalf: prevMaxes.deadliftHalf + 10, // +5kg
    ohpHalf: prevMaxes.ohpHalf + 5, // +2.5kg
  };

  const generated = generateBlock({ plates, maxes, overrides: [] });

  const names = new Set<string>();
  for (const week of generated.weeks) {
    for (const dayId of [1, 2, 3, 4] as const) {
      for (const ex of week.days[dayId] ?? []) names.add(ex.exerciseName);
    }
  }
  const exerciseRows = await prisma.exercise.findMany({ where: { name: { in: Array.from(names) } } });
  const exerciseIdByName = new Map(exerciseRows.map((e) => [e.name, e.id]));
  const missing = Array.from(names).filter((n) => !exerciseIdByName.has(n));

  const blockNumber = block1.blockNumber + 1;
  console.log(`Block 1: ${block1.id} (number ${block1.blockNumber})`);
  console.log(`Would create Block ${blockNumber} with maxes (kg): bench ${maxes.benchHalf / 2}, squat ${maxes.squatHalf / 2}, deadlift ${maxes.deadliftHalf / 2}, ohp ${maxes.ohpHalf / 2}`);
  console.log(`${generated.weeks.length} weeks, ${names.size} distinct exercises referenced.`);
  if (missing.length > 0) console.log("MISSING from exercise library (would be skipped):", missing);

  if (!apply) {
    console.log("\nDry run only — pass --apply to write.");
    return;
  }
  if (missing.length > 0) throw new Error(`Refusing to apply — missing exercises: ${missing.join(", ")}`);

  const blockId = randomUUID();
  const startedAt = new Date();
  startedAt.setDate(startedAt.getDate() - 42); // ~6 weeks ago, so it reads as a real finished block
  let sessionDate = new Date(startedAt);

  const sessionRows: { id: string; userId: string; name: string; date: Date; status: string; finishedAt: Date }[] = [];
  const entryRows: { id: string; sessionId: string; exerciseId: string; orderIndex: number }[] = [];
  const setRows: { id: string; entryId: string; setNumber: number; weight: number; reps: number; rir: number | null; isWarmup: boolean; isDone: boolean; completedAt: Date }[] = [];

  for (const week of generated.weeks) {
    for (const dayId of [1, 2, 3, 4] as const) {
      const dayExercises = week.days[dayId] ?? [];
      if (dayExercises.length === 0) continue;

      const sessionId = randomUUID();
      const thisDate = new Date(sessionDate);
      sessionDate.setDate(sessionDate.getDate() + 2); // one training day every ~2 calendar days

      sessionRows.push({
        id: sessionId,
        userId: USER_ID,
        name: `Day ${dayId} — Block ${blockNumber}, Week ${week.weekNumber}`,
        date: thisDate,
        status: "completed",
        finishedAt: thisDate,
      });

      let orderIndex = 0;
      for (const ex of dayExercises) {
        const exerciseId = exerciseIdByName.get(ex.exerciseName)!;
        const entryId = randomUUID();
        entryRows.push({ id: entryId, sessionId, exerciseId, orderIndex: orderIndex++ });

        let setNumber = 1;
        for (const g of ex.groups) {
          const weightKg = halfToKg(g.weightHalf);
          for (let i = 0; i < g.sets; i++) {
            setRows.push({
              id: randomUUID(),
              entryId,
              setNumber: setNumber++,
              weight: weightKg,
              reps: g.isWarmup ? g.reps : repsFor(ex.exerciseName, g.key, week.weekNumber, g.reps),
              rir: g.isWarmup ? null : rirFor(ex.exerciseName, week.weekNumber, g.prescribedRir),
              isWarmup: g.isWarmup,
              isDone: true,
              completedAt: thisDate,
            });
          }
        }
      }
    }
  }

  console.log(`\nInserting Block ${blockNumber}, ${sessionRows.length} sessions, ${entryRows.length} entries, ${setRows.length} sets...`);

  await prisma.powerSplitBlock.create({
    data: {
      id: blockId,
      userId: USER_ID,
      blockNumber,
      plates: JSON.stringify(plates),
      maxes: JSON.stringify(maxes),
      bumps: block1.bumps,
      startedAt,
      closedAt: new Date(),
    },
  });

  await prisma.workoutSession.createMany({ data: sessionRows });
  await prisma.workoutExerciseEntry.createMany({ data: entryRows });
  const CHUNK = 400;
  for (let i = 0; i < setRows.length; i += CHUNK) {
    await prisma.setLog.createMany({ data: setRows.slice(i, i + CHUNK) });
  }

  console.log(`Done. Block ${blockNumber} (${blockId}) created and closed.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
