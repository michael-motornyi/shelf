-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_MovieItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "screenshotId" TEXT,
    "tmdbId" INTEGER,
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
CREATE UNIQUE INDEX "MovieItem_tmdbId_mediaType_key" ON "MovieItem"("tmdbId", "mediaType");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
