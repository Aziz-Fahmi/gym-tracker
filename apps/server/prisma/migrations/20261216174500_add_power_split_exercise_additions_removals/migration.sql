-- AlterTable
ALTER TABLE "PowerSplitBlock" ADD COLUMN "exerciseAdditions" TEXT NOT NULL DEFAULT '[]';
ALTER TABLE "PowerSplitBlock" ADD COLUMN "exerciseRemovals" TEXT NOT NULL DEFAULT '[]';
