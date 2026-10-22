-- AlterTable
ALTER TABLE "ActivityLog" ADD COLUMN "targetDurationSec" INTEGER;

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_ProgramSet" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "slotId" TEXT NOT NULL,
    "setNumber" INTEGER NOT NULL,
    "percentOfTM" REAL,
    "targetReps" INTEGER,
    "isAmrap" BOOLEAN NOT NULL DEFAULT false,
    "isWarmup" BOOLEAN NOT NULL DEFAULT false,
    "isDropset" BOOLEAN NOT NULL DEFAULT false,
    "fixedWeight" REAL,
    "exerciseId" TEXT,
    CONSTRAINT "ProgramSet_slotId_fkey" FOREIGN KEY ("slotId") REFERENCES "ProgramExerciseSlot" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ProgramSet_exerciseId_fkey" FOREIGN KEY ("exerciseId") REFERENCES "Exercise" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_ProgramSet" ("exerciseId", "fixedWeight", "id", "isAmrap", "percentOfTM", "setNumber", "slotId", "targetReps") SELECT "exerciseId", "fixedWeight", "id", "isAmrap", "percentOfTM", "setNumber", "slotId", "targetReps" FROM "ProgramSet";
DROP TABLE "ProgramSet";
ALTER TABLE "new_ProgramSet" RENAME TO "ProgramSet";
CREATE INDEX "ProgramSet_slotId_setNumber_idx" ON "ProgramSet"("slotId", "setNumber");
CREATE TABLE "new_SetLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "entryId" TEXT NOT NULL,
    "setNumber" INTEGER NOT NULL,
    "weight" REAL NOT NULL,
    "reps" INTEGER NOT NULL,
    "rpe" REAL,
    "rir" INTEGER,
    "isWarmup" BOOLEAN NOT NULL DEFAULT false,
    "isAmrap" BOOLEAN NOT NULL DEFAULT false,
    "isDropset" BOOLEAN NOT NULL DEFAULT false,
    "isDone" BOOLEAN NOT NULL DEFAULT false,
    "completedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SetLog_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "WorkoutExerciseEntry" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_SetLog" ("completedAt", "entryId", "id", "isAmrap", "isDone", "isWarmup", "reps", "rir", "rpe", "setNumber", "weight") SELECT "completedAt", "entryId", "id", "isAmrap", "isDone", "isWarmup", "reps", "rir", "rpe", "setNumber", "weight" FROM "SetLog";
DROP TABLE "SetLog";
ALTER TABLE "new_SetLog" RENAME TO "SetLog";
CREATE INDEX "SetLog_entryId_setNumber_idx" ON "SetLog"("entryId", "setNumber");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
