-- Soft-delete support for Program, WorkoutSession, ActivityLog — see lib/trash.ts
ALTER TABLE "Program" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "WorkoutSession" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "ActivityLog" ADD COLUMN "deletedAt" TIMESTAMP(3);
