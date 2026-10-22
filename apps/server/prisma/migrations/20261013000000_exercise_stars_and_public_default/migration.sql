-- AlterTable
ALTER TABLE "Exercise" ADD COLUMN     "starredMuscles" TEXT;

-- AlterTable
ALTER TABLE "User" ALTER COLUMN "visibility" SET DEFAULT 'public';
