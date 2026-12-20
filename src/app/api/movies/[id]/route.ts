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

  if (item.screenshot) {
    if (item.screenshot.imageUrl.startsWith("/uploads/")) {
      const filename = item.screenshot.imageUrl.slice("/uploads/".length);
      if (!isImageFilename(filename)) {
        return NextResponse.json(
          { error: "Invalid screenshot path." },
          { status: 500 },
        );
      }
      try {
        await deleteScreenshot(filename);
      } catch (error) {
        console.error("Could not delete screenshot:", error);
        return NextResponse.json(
          { error: "Unable to delete screenshot." },
          { status: 500 },
        );
      }
    } else if (item.screenshot.imageUrl.startsWith(TELEGRAM_IMAGE_PREFIX)) {
      const filename = item.screenshot.imageUrl.slice(
        TELEGRAM_IMAGE_PREFIX.length,
      );
      if (!isImageFilename(filename)) {
        return NextResponse.json(
          { error: "Invalid screenshot path." },
          { status: 500 },
        );
      }
      try {
        await deleteTelegramScreenshot(telegramStorageConfig(), filename);
      } catch (error) {
        console.error("Could not delete Telegram screenshot:", error);
        return NextResponse.json(
          { error: "Unable to delete screenshot." },
          { status: 500 },
        );
      }
    }
    await prisma.screenshot.delete({ where: { id: item.screenshot.id } });
  } else {
    await prisma.movieItem.delete({ where: { id } });
  }

  return NextResponse.json({ success: true });
}
