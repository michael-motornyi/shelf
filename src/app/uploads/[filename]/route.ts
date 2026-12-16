import { requireApiAccess } from "@/lib/access";
import { isImageFilename } from "@/lib/image";
import { downloadScreenshot } from "@/lib/storage";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ filename: string }> },
) {
  const denied = await requireApiAccess(request);
  if (denied) return denied;
  const { filename } = await params;
  if (!isImageFilename(filename)) {
    return Response.json({ error: "Image not found." }, { status: 404 });
  }
  try {
    const image = await downloadScreenshot(filename);
    return new Response(image, {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Type": image.type,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return Response.json({ error: "Image not found." }, { status: 404 });
    }
    console.error("Screenshot read failed:", error);
    return Response.json({ error: "Unable to load image." }, { status: 500 });
  }
}
