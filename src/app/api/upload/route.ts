import { z } from "zod";
import { requireApiAccess } from "@/lib/access";
import { imageFilename, imageValidationError } from "@/lib/image";
import { prisma } from "@/lib/prisma";
import { createScreenshotUploadUrl } from "@/lib/storage";

export async function POST(request: Request) {
  const denied = await requireApiAccess(request);
  if (denied) return denied;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = z
    .object({ type: z.string(), size: z.number() })
    .strict()
    .safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Invalid image details." }, { status: 400 });
  }
  const validationError = imageValidationError(
    parsed.data.type,
    parsed.data.size,
  );
  if (validationError)
    return Response.json({ error: validationError }, { status: 400 });

  try {
    const filename = imageFilename(parsed.data.type);
    const uploadUrl = await createScreenshotUploadUrl(filename);
    const screenshot = await prisma.screenshot.create({
      data: { imageUrl: `/uploads/${filename}` },
      select: { id: true },
    });
    return Response.json(
      { screenshotId: screenshot.id, uploadUrl },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Could not prepare screenshot upload:", error);
    return Response.json(
      { error: "Could not prepare screenshot upload." },
      { status: 500 },
    );
  }
}
