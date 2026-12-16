import { requireApiAccess } from "@/lib/access";
import {
  imageFilename,
  imageValidationError,
  MAX_IMAGE_BYTES,
} from "@/lib/image";
import { prisma } from "@/lib/prisma";
import { deleteScreenshot, uploadScreenshot } from "@/lib/storage";

export async function POST(request: Request) {
  const denied = await requireApiAccess(request);
  if (denied) return denied;
  const type = request.headers.get("content-type") ?? "";
  const contentLength = Number(request.headers.get("content-length"));
  const declaredSize = Number.isSafeInteger(contentLength) ? contentLength : 0;
  const declaredError = imageValidationError(type, declaredSize);
  if (declaredError && declaredSize > 0) {
    return Response.json({ error: declaredError }, { status: 400 });
  }

  try {
    const reader = request.body?.getReader();
    if (!reader) {
      return Response.json(
        { error: "Image must be non-empty and no larger than 20 MB." },
        { status: 400 },
      );
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_IMAGE_BYTES) {
        await reader.cancel();
        return Response.json(
          { error: "Image must be non-empty and no larger than 20 MB." },
          { status: 400 },
        );
      }
      chunks.push(value);
    }
    const validationError = imageValidationError(type, size);
    if (validationError) {
      return Response.json({ error: validationError }, { status: 400 });
    }

    const filename = imageFilename(type);
    await uploadScreenshot(
      filename,
      new File([Buffer.concat(chunks, size)], filename, { type }),
    );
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
    return Response.json(
      { screenshotId: screenshot.id },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Could not save screenshot upload:", error);
    return Response.json(
      { error: "Could not save screenshot upload." },
      { status: 500 },
    );
  }
}
