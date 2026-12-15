import { requireApiAccess } from "@/lib/access";
import { isImageFilename } from "@/lib/image";
import { screenshotDownloadUrl } from "@/lib/storage";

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
    const url = await screenshotDownloadUrl(filename);
    return new Response(null, {
      status: 302,
      headers: { Location: url, "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("Screenshot read failed:", error);
    return Response.json({ error: "Unable to load image." }, { status: 500 });
  }
}
