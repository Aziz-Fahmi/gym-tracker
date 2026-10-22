// Phase B of the SQLite -> Postgres migration: reads the JSON dumped by
// export-sqlite-data.ts and re-inserts every row into the (freshly
// migrated, empty) Postgres database, preserving every original cuid
// exactly via explicit `id` fields in createMany — @default(cuid()) only
// fires when `id` is absent from the input.
//
// Run with DATABASE_URL already pointed at Postgres (the normal .env value
// after Phase 1's schema/migration switch):
//   npx tsx scripts/import-postgres-data.ts
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const dataDir = path.resolve(__dirname, "../data-export");

// FK-dependency order — a model must come after everything it references.
// Chunk size is small for base64/JSON-heavy models (large rows blow past
// statement/packet limits in a single multi-row INSERT), larger elsewhere.
const MODELS: Array<{ name: string; chunk: number }> = [
  { name: "user", chunk: 5 },
  { name: "exercise", chunk: 25 },
  { name: "activity", chunk: 25 },
  { name: "trainingMax", chunk: 200 },
  { name: "bodyMetricLog", chunk: 10 },
  { name: "program", chunk: 200 },
  { name: "programWeek", chunk: 200 },
  { name: "programDay", chunk: 200 },
  { name: "programDayActivity", chunk: 200 },
  { name: "programExerciseSlot", chunk: 200 },
  { name: "programSet", chunk: 200 },
  { name: "workoutSession", chunk: 5 },
  { name: "workoutExerciseEntry", chunk: 200 },
  { name: "setLog", chunk: 200 },
  { name: "activityLog", chunk: 50 },
];

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

async function main() {
  for (const { name, chunk: chunkSize } of MODELS) {
    const file = path.join(dataDir, `${name}.json`);
    const rows: Record<string, unknown>[] = JSON.parse(fs.readFileSync(file, "utf-8"));

    let inserted = 0;
    for (const batch of chunk(rows, chunkSize)) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (prisma as any)[name].createMany({ data: batch });
      inserted += batch.length;
    }
    console.log(`${name}: inserted ${inserted}/${rows.length}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
