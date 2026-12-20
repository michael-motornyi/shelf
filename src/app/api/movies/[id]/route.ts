import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAccess } from "@/lib/access";
import { isImageFilename } from "@/lib/image";
import { prisma } from "@/lib/prisma";
import { deleteScreenshot } from "@/lib/storage";
import {
  deleteTelegramScreenshot,
  TELEGRAM_IMAGE_PREFIX,
} from "@/lib/telegram-storage";
import { telegramStorageConfig } from "@/lib/telegram-storage-server";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  const denied = await requireApiAccess(request);
  if (denied) return denied;
  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = z.object({ watched: z.boolean() }).strict().safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Only watched status can be updated." },
      { status: 400 },
    );
  }
  const existing = await prisma.movieItem.findUnique({ where: { id } });
  if (!existing)
    return NextResponse.json({ error: "Movie not found" }, { status: 404 });

  const item = await prisma.movieItem.update({
    where: { id },
    data: parsed.data,
  });

  return NextResponse.json({ movie: item });
}

export async function DELETE(request: Request, context: RouteContext) {
  const denied = await requireApiAccess(request);
  if (denied) return denied;
  const { id } = await context.params;
  const item = await prisma.movieItem.findUnique({
    where: { id },
    include: { screenshot: true },
  });
  if (!item)
    return NextResponse.json({ error: "Movie not found" }, { status: 404 });

  if (!item.screenshot) {
    await prisma.movieItem.delete({ where: { id } });
    return NextResponse.json({ success: true });
  }

  const screenshot = item.screenshot;
  const deleteImage = async () => {
    if (screenshot.imageUrl.startsWith("/uploads/")) {
      const filename = screenshot.imageUrl.slice("/uploads/".length);
      if (!isImageFilename(filename)) {
        throw new Error("Invalid screenshot path.");
      }
      await deleteScreenshot(filename);
    } else if (screenshot.imageUrl.startsWith(TELEGRAM_IMAGE_PREFIX)) {
      const filename = screenshot.imageUrl.slice(TELEGRAM_IMAGE_PREFIX.length);
      if (!isImageFilename(filename)) {
        throw new Error("Invalid screenshot path.");
      }
      await deleteTelegramScreenshot(telegramStorageConfig(), filename);
    }
  };
  try {
    const deleted = await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Screenshot" WHERE id = ${screenshot.id} FOR UPDATE`;
        const existing = await tx.movieItem.findUnique({ where: { id } });
        if (!existing) return false;
        const count = await tx.movieItem.count({
          where: { screenshotId: screenshot.id },
        });
        const pending = await tx.movieChoice.count({
          where: { screenshotId: screenshot.id },
        });
        if (count > 1 || pending > 0) {
          await tx.movieItem.delete({ where: { id } });
        } else {
          await deleteImage();
          await tx.screenshot.delete({ where: { id: screenshot.id } });
        }
        return true;
      },
      { timeout: 30000 },
    );
    if (!deleted)
      return NextResponse.json({ error: "Movie not found" }, { status: 404 });
  } catch (error) {
    console.error("Could not delete movie or screenshot:", error);
    return NextResponse.json(
      { error: "Unable to delete movie or screenshot." },
      { status: 500 },
    );
  }

  return NextResponse.json({ success: true });
}
