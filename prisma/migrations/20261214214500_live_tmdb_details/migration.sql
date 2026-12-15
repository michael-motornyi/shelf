-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_MovieItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "screenshotId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "releaseYear" INTEGER,
    "mediaType" TEXT NOT NULL,
    "watched" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MovieItem_screenshotId_fkey" FOREIGN KEY ("screenshotId") REFERENCES "Screenshot" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_MovieItem" ("createdAt", "id", "mediaType", "releaseYear", "screenshotId", "title", "watched") SELECT "createdAt", "id", "mediaType", "releaseYear", "screenshotId", "title", "watched" FROM "MovieItem";
DROP TABLE "MovieItem";
ALTER TABLE "new_MovieItem" RENAME TO "MovieItem";
CREATE TABLE "new_Screenshot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "imageUrl" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_Screenshot" ("category", "createdAt", "id", "imageUrl", "status") SELECT "category", "createdAt", "id", "imageUrl", "status" FROM "Screenshot";
DROP TABLE "Screenshot";
ALTER TABLE "new_Screenshot" RENAME TO "Screenshot";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
