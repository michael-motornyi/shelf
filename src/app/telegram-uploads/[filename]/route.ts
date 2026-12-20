import { requireApiAccess } from "@/lib/access";
import { isImageFilename } from "@/lib/image";
import { downloadTelegramScreenshot } from "@/lib/telegram-storage";
import { telegramStorageConfig } from "@/lib/telegram-storage-server";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ filename: string }> },
) {
  const denied = await requireApiAccess(request);
  if (denied) return denied;
  const { filename } = await params;
  if (!isImageFilename(filename))
    return Response.json({ error: "Image not found." }, { status: 404 });
  try {
    const image = await downloadTelegramScreenshot(
      telegramStorageConfig(),
      filename,
    );
    if (!image)
      return Response.json({ error: "Image not found." }, { status: 404 });
    return new Response(image, {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Type": image.type,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Telegram screenshot read failed:", error);
    return Response.json({ error: "Unable to load image." }, { status: 500 });
  }
}
