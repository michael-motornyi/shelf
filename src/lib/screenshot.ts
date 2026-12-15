import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { Prisma } from "@prisma/client";
import { localImageDataUrl } from "@/lib/image";
import { type ParsedResult, parseScreenshot } from "@/lib/parsers/registry";
import { prisma } from "@/lib/prisma";
import { VisionError } from "@/lib/vision";

const imageExtensions: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

export function imageValidationError(type: string, size: number) {
  if (!imageExtensions[type]) {
    return "Unsupported image format. Use JPEG, PNG, WebP, or GIF.";
  }
  if (size === 0 || size > MAX_IMAGE_BYTES) {
    return "Image must be non-empty and no larger than 20 MB.";
  }
  return null;
}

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

  const uploadDir = path.join(process.cwd(), "uploads");
  await mkdir(uploadDir, { recursive: true });
  const filename = `${crypto.randomUUID()}.${imageExtensions[file.type]}`;
  const diskPath = path.join(uploadDir, filename);
  await writeFile(diskPath, Buffer.from(await file.arrayBuffer()));
  const screenshot = await prisma.screenshot.create({
    data: { imageUrl: `/uploads/${filename}`, status: "PENDING" },
  });

  let parsed: ParsedResult | undefined;
  let processingError: string | undefined;
  try {
    parsed = await parseScreenshot(await localImageDataUrl(diskPath));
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
            screenshotId: screenshot.id,
            title: parsed.item.title,
            releaseYear: parsed.item.releaseYear,
            mediaType: parsed.item.mediaType,
          },
        });
      }
      await tx.screenshot.update({
        where: { id: screenshot.id },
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
      await prisma.screenshot.delete({ where: { id: screenshot.id } });
      await unlink(diskPath);
      return { status: "duplicate" };
    }
    throw error;
  }

  if (processingError)
    return {
      status: "failed",
      error: processingError,
      screenshotId: screenshot.id,
    };
  if (parsed?.category === "MOVIE")
    return {
      status: "added",
      title: parsed.item.title,
      screenshotId: screenshot.id,
    };
  return { status: "other", screenshotId: screenshot.id };
}
