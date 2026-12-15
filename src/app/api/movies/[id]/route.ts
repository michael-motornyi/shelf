import { unlink } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAccess } from "@/lib/access";
import { prisma } from "@/lib/prisma";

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

  await prisma.movieItem.delete({ where: { id } });
  if (item.screenshot) {
    await prisma.screenshot.delete({ where: { id: item.screenshot.id } });

    if (item.screenshot.imageUrl.startsWith("/uploads/")) {
      const diskPath = path.join(
        process.cwd(),
        "uploads",
        path.basename(item.screenshot.imageUrl),
      );
      await unlink(diskPath).catch(() => undefined);
    }
  }

  return NextResponse.json({ success: true });
}
