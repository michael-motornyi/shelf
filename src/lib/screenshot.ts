import { Prisma } from "@prisma/client";
import {
  imageFilename,
  imageValidationError,
  isImageFilename,
} from "@/lib/image";
import { type ParsedResult, parseScreenshot } from "@/lib/parsers/registry";
import { prisma } from "@/lib/prisma";
import {
  deleteScreenshot,
  downloadScreenshot,
  uploadScreenshot,
} from "@/lib/storage";
import { VisionError } from "@/lib/vision";

export type ScreenshotResult =
  | { status: "added"; screenshotId: string; title: string }
  | { status: "other"; screenshotId: string }
  | { status: "failed"; screenshotId?: string; error: string }
  | { status: "duplicate" };

export async function processScreenshot(
  file: File,
  telegramUpdateId?: string,
): Promise<ScreenshotResult> {
  const validationError = imageValidationError(file.type, file.size);
  if (validationError) return { status: "failed", error: validationError };

  const filename = imageFilename(file.type);
  await uploadScreenshot(filename, file);
  let screenshot: { id: string };
  try {
    screenshot = await prisma.screenshot.create({
      data: { imageUrl: `/uploads/${filename}` },
      select: { id: true },
    });
  } catch (error) {
    try {
      await deleteScreenshot(filename);
    } catch (cleanupError) {
      console.error("Could not remove uploaded screenshot:", cleanupError);
    }
    throw error;
  }
  return processUploadedScreenshot(screenshot.id, telegramUpdateId);
}

export async function processUploadedScreenshot(
  screenshotId: string,
  telegramUpdateId?: string,
): Promise<ScreenshotResult> {
  const screenshot = await prisma.screenshot.findUnique({
    where: { id: screenshotId },
  });
  if (!screenshot || !screenshot.imageUrl.startsWith("/uploads/")) {
    return { status: "failed", error: "Screenshot not found." };
  }
  const filename = screenshot.imageUrl.slice("/uploads/".length);
  if (!isImageFilename(filename)) {
    throw new Error("Invalid screenshot storage path.");
  }
  const claimed = await prisma.screenshot.updateMany({
    where: { id: screenshotId, status: "PENDING" },
    data: { status: "PROCESSING" },
  });
  if (claimed.count !== 1) {
    return {
      status: "failed",
      error: "Screenshot is already being processed.",
    };
  }

  let parsed: ParsedResult | undefined;
  let processingError: string | undefined;
  try {
    const blob = await downloadScreenshot(filename);
    const validationError = imageValidationError(blob.type, blob.size);
    if (validationError) {
      processingError = validationError;
    } else {
      const bytes = Buffer.from(await blob.arrayBuffer());
      parsed = await parseScreenshot(
        `data:${blob.type};base64,${bytes.toString("base64")}`,
      );
    }
  } catch (error) {
    console.error("Screenshot processing failed:", error);
    processingError =
      error instanceof VisionError
        ? error.message
        : "Processing failed. Check the server logs and try again.";
  }

  try {
    await prisma.$transaction(async (tx) => {
      if (telegramUpdateId) {
        await tx.telegramUpdate.create({ data: { id: telegramUpdateId } });
      }
      if (parsed?.category === "MOVIE") {
        await tx.movieItem.create({
          data: {
            screenshotId,
            title: parsed.item.title,
            releaseYear: parsed.item.releaseYear,
            mediaType: parsed.item.mediaType,
          },
        });
      }
      await tx.screenshot.update({
        where: { id: screenshotId },
        data: {
          category: parsed?.category ?? "UNKNOWN",
          status: processingError ? "FAILED" : "PROCESSED",
        },
      });
    });
  } catch (error) {
    if (
      telegramUpdateId &&
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002" &&
      (await prisma.telegramUpdate.findUnique({
        where: { id: telegramUpdateId },
      }))
    ) {
      await deleteScreenshot(filename);
      await prisma.screenshot.delete({ where: { id: screenshotId } });
      return { status: "duplicate" };
    }
    throw error;
  }

  if (processingError)
    return { status: "failed", error: processingError, screenshotId };
  if (parsed?.category === "MOVIE")
    return {
      status: "added",
      title: parsed.item.title,
      screenshotId,
    };
  return { status: "other", screenshotId };
}
