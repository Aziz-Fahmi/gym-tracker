-- AlterTable
ALTER TABLE "Activity" ADD COLUMN "hasDistance" BOOLEAN NOT NULL DEFAULT true;

-- Preserve current behavior for the shared library: these were previously
-- hidden from showing a distance field by a hardcoded name list on the
-- client (lib/activityIcons.tsx's NO_DISTANCE_ACTIVITIES) rather than a
-- stored column. Backfill them to false so nothing visibly changes for
-- existing activities until an admin deliberately flips one.
UPDATE "Activity" SET "hasDistance" = false
WHERE "name" IN (
  'Martial Arts', 'Yoga', 'Basketball', 'Soccer', 'Tennis',
  'American Football', 'Baseball', 'Volleyball', 'Boxing', 'Rock Climbing'
);
