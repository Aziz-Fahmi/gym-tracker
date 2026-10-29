// One-off: lists every exercise flagged `markedForRemoval` (via the Exercise
// Library's mark-mode multi-select) with its real usage count, then
// hard-deletes whichever ones have zero usage. Mirrors the logic in
// routes/admin.ts's GET /admin/marked-exercises and POST
// /admin/marked-exercises/delete-unused — run as a script instead of through
// the HTTP API since this needs to run directly against the production DB.
//
// Run with: npx tsx scripts/cleanup-marked-exercises.ts        (dry run, lists only)
//           npx tsx scripts/cleanup-marked-exercises.ts --delete   (also deletes unused)

import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function computeUsage(ids: string[]): Promise<Map<string, number>> {
  const idSet = new Set(ids);
  const [favoriteCounts, tmCounts, slotCounts, setCounts, entryCounts, usersWithPrTable] = await Promise.all([
    prisma.exerciseFavorite.groupBy({ by: ["exerciseId"], where: { exerciseId: { in: ids } }, _count: { _all: true } }),
    prisma.trainingMax.groupBy({ by: ["exerciseId"], where: { exerciseId: { in: ids } }, _count: { _all: true } }),
    prisma.programExerciseSlot.groupBy({ by: ["exerciseId"], where: { exerciseId: { in: ids } }, _count: { _all: true } }),
    prisma.programSet.groupBy({ by: ["exerciseId"], where: { exerciseId: { in: ids } }, _count: { _all: true } }),
    prisma.workoutExerciseEntry.groupBy({ by: ["exerciseId"], where: { exerciseId: { in: ids } }, _count: { _all: true } }),
    prisma.user.findMany({ select: { prTableExerciseIds: true } }),
  ]);

  const usage = new Map<string, number>();
  function tally(rows: Array<{ exerciseId: string | null; _count: { _all: number } }>) {
    for (const r of rows) {
      if (!r.exerciseId) continue;
      usage.set(r.exerciseId, (usage.get(r.exerciseId) ?? 0) + r._count._all);
    }
  }
  tally(favoriteCounts);
  tally(tmCounts);
  tally(slotCounts);
  tally(setCounts);
  tally(entryCounts);
  for (const u of usersWithPrTable) {
    if (!u.prTableExerciseIds) continue;
    try {
      const prIds = JSON.parse(u.prTableExerciseIds) as string[];
      for (const id of prIds) {
        if (idSet.has(id)) usage.set(id, (usage.get(id) ?? 0) + 1);
      }
    } catch {
      // malformed JSON on an old row — skip
    }
  }
  return usage;
}

async function main() {
  const shouldDelete = process.argv.includes("--delete");

  const exercises = await prisma.exercise.findMany({
    where: { markedForRemoval: true },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });

  if (exercises.length === 0) {
    console.log("No exercises are flagged for removal.");
    return;
  }

  const usage = await computeUsage(exercises.map((e) => e.id));

  const unused = exercises.filter((e) => (usage.get(e.id) ?? 0) === 0);
  const used = exercises.filter((e) => (usage.get(e.id) ?? 0) > 0);

  console.log(`${exercises.length} flagged for removal:\n`);
  for (const e of exercises) {
    const count = usage.get(e.id) ?? 0;
    console.log(`  ${count > 0 ? `[USED x${count}]` : "[unused]  "} ${e.name} (${e.id})`);
  }

  console.log(`\n${unused.length} unused, ${used.length} still in use.`);

  if (shouldDelete && unused.length > 0) {
    await prisma.exercise.deleteMany({ where: { id: { in: unused.map((e) => e.id) } } });
    console.log(`\nDeleted ${unused.length} unused exercise(s).`);
  } else if (!shouldDelete && unused.length > 0) {
    console.log("\n(dry run — pass --delete to actually remove the unused ones)");
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
