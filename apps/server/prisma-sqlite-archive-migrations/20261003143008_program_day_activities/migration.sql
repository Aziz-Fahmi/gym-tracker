-- CreateTable
CREATE TABLE "ProgramDayActivity" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "dayId" TEXT NOT NULL,
    "activityId" TEXT NOT NULL,
    "orderIndex" INTEGER NOT NULL,
    "targetDurationSec" INTEGER,
    CONSTRAINT "ProgramDayActivity_dayId_fkey" FOREIGN KEY ("dayId") REFERENCES "ProgramDay" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ProgramDayActivity_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "Activity" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ProgramDayActivity_dayId_orderIndex_idx" ON "ProgramDayActivity"("dayId", "orderIndex");
