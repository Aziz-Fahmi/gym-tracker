-- AlterTable
ALTER TABLE "User" ADD COLUMN "premiumTrack" TEXT;

-- Backfill: every account that was already premium before this field
-- existed was necessarily on Power Split (Bodybuilding didn't exist yet).
UPDATE "User" SET "premiumTrack" = 'powerlifting' WHERE "isPremium" = true;
