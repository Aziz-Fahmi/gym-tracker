-- AlterTable
ALTER TABLE "BodyMetricLog" ADD COLUMN "imageUrl" TEXT;

-- AlterTable
ALTER TABLE "WorkoutSession" ADD COLUMN "mediaType" TEXT;
ALTER TABLE "WorkoutSession" ADD COLUMN "mediaUrl" TEXT;
