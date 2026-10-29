// One-off (2026-10-29), run once against production:
//
// 1. Promotes the existing "Barbell Close-Grip Bench Press" exercise from a
//    custom/owned row to a shared library row, so every account's
//    Powerlifting split can use it (see exerciseNames.ts).
// 2. Adds a new "Barbell Paused Bench Press" shared library exercise,
//    cloning Barbell Bench Press's gymvisual gif/photo (no distinct paused
//    variant exists anywhere, and the lift looks identical either way).
//    `gymvisualId` is deliberately left null — reusing "0025" would make
//    `import-exercises.ts`'s by-gymvisualId upsert key ambiguous between
//    this row and the real Barbell Bench Press on a future re-import.
// 3. Migrates any already-generated PowerSplitBlock's stored `overrides`
//    JSON: an override on lineId "d2_paused_bench" or "d4_close_grip_bench"
//    that still has the old `exerciseName: "Barbell Bench Press"` is
//    rewritten to the new real exercise name, so existing weight edits on
//    those lines keep matching (see powerSplit/overrides.ts, which matches
//    by exerciseName + lineId).
//
// Run with: npx tsx scripts/add-paused-bench-and-fix-close-grip.ts         (dry run)
//           npx tsx scripts/add-paused-bench-and-fix-close-grip.ts --apply

import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const BENCH_NAME = "Barbell Bench Press";
const CLOSE_GRIP_NAME = "Barbell Close-Grip Bench Press";
const PAUSED_NAME = "Barbell Paused Bench Press";

async function main() {
  const apply = process.argv.includes("--apply");

  const bench = await prisma.exercise.findFirst({ where: { name: BENCH_NAME } });
  if (!bench) throw new Error(`"${BENCH_NAME}" not found`);

  const closeGrip = await prisma.exercise.findFirst({ where: { name: CLOSE_GRIP_NAME } });
  if (!closeGrip) throw new Error(`"${CLOSE_GRIP_NAME}" not found`);

  console.log(`Found "${BENCH_NAME}" (${bench.id}).`);
  console.log(`Found "${CLOSE_GRIP_NAME}" (${closeGrip.id}) — isCustom=${closeGrip.isCustom}, createdById=${closeGrip.createdById}.`);

  const existingPaused = await prisma.exercise.findFirst({ where: { name: PAUSED_NAME } });
  if (existingPaused) {
    console.log(`"${PAUSED_NAME}" already exists (${existingPaused.id}) — skipping creation.`);
  } else {
    console.log(`Will create "${PAUSED_NAME}", cloning media from "${BENCH_NAME}".`);
  }

  const pausedInstructionsEn =
    "Lie flat on a bench with your feet flat on the ground and your back pressed against the bench. Grasp the barbell with an overhand grip slightly wider than shoulder-width apart. Lift the barbell off the rack and hold it directly above your chest with your arms fully extended. Lower the barbell slowly towards your chest, keeping your elbows tucked in. Pause for 2 seconds with the barbell resting on your chest — no bounce. Push the barbell back up to the starting position by extending your arms. Repeat for the desired number of repetitions.";
  const pausedStepsEn = [
    "Lie flat on a bench with your feet flat on the ground and your back pressed against the bench.",
    "Grasp the barbell with an overhand grip slightly wider than shoulder-width apart.",
    "Lift the barbell off the rack and hold it directly above your chest with your arms fully extended.",
    "Lower the barbell slowly towards your chest, keeping your elbows tucked in.",
    "Pause for 2 seconds with the barbell resting on your chest — no bounce.",
    "Push the barbell back up to the starting position by extending your arms.",
    "Repeat for the desired number of repetitions.",
  ];

  // Any stored PowerSplitBlock override still pointing at the old
  // (pre-migration) exerciseName for these two lines.
  const blocks = await prisma.powerSplitBlock.findMany({ select: { id: true, overrides: true } });
  const blocksNeedingFix = blocks
    .map((b) => {
      let overrides: Array<{ exerciseName: string; lineId: string | null }>;
      try {
        overrides = JSON.parse(b.overrides);
      } catch {
        return null;
      }
      const touched = overrides.some(
        (o) => o.exerciseName === BENCH_NAME && (o.lineId === "d2_paused_bench" || o.lineId === "d4_close_grip_bench")
      );
      return touched ? { id: b.id, overrides } : null;
    })
    .filter((x): x is { id: string; overrides: Array<{ exerciseName: string; lineId: string | null }> } => x != null);

  console.log(`${blocksNeedingFix.length} PowerSplitBlock row(s) have an override on the paused/close-grip line needing a rename.`);

  if (!apply) {
    console.log("\n(dry run — pass --apply to actually make these changes)");
    return;
  }

  await prisma.exercise.update({ where: { id: closeGrip.id }, data: { isCustom: false, createdById: null } });
  console.log(`Promoted "${CLOSE_GRIP_NAME}" to a shared library exercise.`);

  if (!existingPaused) {
    const created = await prisma.exercise.create({
      data: {
        name: PAUSED_NAME,
        category: bench.category,
        muscleGroups: bench.muscleGroups,
        primaryMuscleGroups: bench.primaryMuscleGroups,
        equipment: bench.equipment,
        isTimed: bench.isTimed,
        isCustom: false,
        createdById: null,
        mediaSource: bench.mediaSource,
        mediaLicense: bench.mediaLicense,
        gifPath: bench.gifPath,
        thumbPath: bench.thumbPath,
        primaryMuscles: bench.primaryMuscles,
        secondaryMuscles: bench.secondaryMuscles,
        instructions: JSON.stringify({ en: pausedInstructionsEn }),
        instructionSteps: JSON.stringify({ en: pausedStepsEn }),
      },
    });
    console.log(`Created "${PAUSED_NAME}" (${created.id}).`);
  }

  for (const b of blocksNeedingFix) {
    const fixed = b.overrides.map((o) =>
      o.exerciseName === BENCH_NAME && o.lineId === "d2_paused_bench"
        ? { ...o, exerciseName: PAUSED_NAME }
        : o.exerciseName === BENCH_NAME && o.lineId === "d4_close_grip_bench"
          ? { ...o, exerciseName: CLOSE_GRIP_NAME }
          : o
    );
    await prisma.powerSplitBlock.update({ where: { id: b.id }, data: { overrides: JSON.stringify(fixed) } });
  }
  console.log(`Fixed overrides on ${blocksNeedingFix.length} PowerSplitBlock row(s).`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
