-- AlterTable
ALTER TABLE "User" ADD COLUMN     "experienceLevel" TEXT NOT NULL DEFAULT 'beginner',
ADD COLUMN     "isPremium" BOOLEAN NOT NULL DEFAULT false;
