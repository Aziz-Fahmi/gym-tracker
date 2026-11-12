-- AlterTable
ALTER TABLE "User" ADD COLUMN "bodybuildingProgramId" TEXT;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_bodybuildingProgramId_fkey" FOREIGN KEY ("bodybuildingProgramId") REFERENCES "Program"("id") ON DELETE SET NULL ON UPDATE CASCADE;
