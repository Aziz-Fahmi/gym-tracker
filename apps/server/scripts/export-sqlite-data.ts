// Phase A of the SQLite -> Postgres migration: dumps every row of every
// model to apps/server/data-export/<Model>.json via plain findMany() (no
// select, so every column including JSON-as-TEXT and base64 media comes
// through verbatim). This file is also the migration's backup — keep it
// until the Postgres port has been verified end-to-end.
//
// Must be run with DATABASE_URL pointed at the SQLite file, e.g.:
//   $env:DATABASE_URL="file:./dev.db"; npx ts-node scripts/export-sqlite-data.ts
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

// Order doesn't matter for export (no FK constraints on read), but keeping it
// matches the FK-dependency order Phase B must insert in.
const MODELS = [
  "user",
  "exercise",
  "activity",
  "trainingMax",
  "bodyMetricLog",
  "program",
  "programWeek",
  "programDay",
  "programDayActivity",
  "programExerciseSlot",
  "programSet",
  "workoutSession",
  "workoutExerciseEntry",
  "setLog",
  "activityLog",
] as const;

async function main() {
  const outDir = path.resolve(__dirname, "../data-export");
  fs.mkdirSync(outDir, { recursive: true });

  for (const model of MODELS) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rows = await (prisma as any)[model].findMany();
    fs.writeFileSync(path.join(outDir, `${model}.json`), JSON.stringify(rows));
    console.log(`${model}: ${rows.length} rows`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
