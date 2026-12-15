CREATE TYPE "ScreenshotStatus" AS ENUM ('PENDING', 'PROCESSING', 'PROCESSED', 'FAILED');
CREATE TYPE "MediaType" AS ENUM ('MOVIE', 'TV_SHOW');

CREATE TABLE "Screenshot" (
    "id" TEXT NOT NULL,
    "imageUrl" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "status" "ScreenshotStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Screenshot_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MovieItem" (
    "id" TEXT NOT NULL,
    "screenshotId" TEXT,
    "tmdbId" INTEGER,
    "title" TEXT NOT NULL,
    "releaseYear" INTEGER,
    "mediaType" "MediaType" NOT NULL,
    "watched" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MovieItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TelegramUpdate" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TelegramUpdate_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MovieItem_tmdbId_mediaType_key" ON "MovieItem"("tmdbId", "mediaType");
ALTER TABLE "MovieItem" ADD CONSTRAINT "MovieItem_screenshotId_fkey" FOREIGN KEY ("screenshotId") REFERENCES "Screenshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Screenshot" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MovieItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TelegramUpdate" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "_prisma_migrations" ENABLE ROW LEVEL SECURITY;
