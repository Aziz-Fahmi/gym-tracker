CREATE TABLE "ExerciseRestDefault" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "exerciseId" TEXT NOT NULL,
    "seconds" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExerciseRestDefault_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ExerciseRestDefault_userId_exerciseId_key" ON "ExerciseRestDefault"("userId", "exerciseId");

ALTER TABLE "ExerciseRestDefault" ADD CONSTRAINT "ExerciseRestDefault_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ExerciseRestDefault" ADD CONSTRAINT "ExerciseRestDefault_exerciseId_fkey" FOREIGN KEY ("exerciseId") REFERENCES "Exercise"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
