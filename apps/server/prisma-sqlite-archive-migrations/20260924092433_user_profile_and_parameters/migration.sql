-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "unit" TEXT NOT NULL DEFAULT 'kg',
    "distanceUnit" TEXT NOT NULL DEFAULT 'km',
    "lengthUnit" TEXT NOT NULL DEFAULT 'cm',
    "language" TEXT NOT NULL DEFAULT 'en',
    "name" TEXT,
    "age" INTEGER,
    "bio" TEXT,
    "sex" TEXT,
    "birthday" DATETIME,
    "pictureUrl" TEXT
);
INSERT INTO "new_User" ("createdAt", "email", "id", "unit") SELECT "createdAt", "email", "id", "unit" FROM "User";
DROP TABLE "User";
ALTER TABLE "new_User" RENAME TO "User";
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
