import { readFile } from "node:fs/promises";
import path from "node:path";
import { requireApiAccess } from "@/lib/access";

const imageTypes: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
};

export async function GET(
  request: Request,
  { params }: { params: Promise<{ filename: string }> },
) {
  const denied = await requireApiAccess(request);
  if (denied) return denied;
  const { filename } = await params;
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|gif)$/.test(
      filename,
    )
  ) {
    return Response.json({ error: "Image not found." }, { status: 404 });
  }
  try {
    const bytes = await readFile(path.join(process.cwd(), "uploads", filename));
    const extension = filename.slice(filename.lastIndexOf(".") + 1);
    return new Response(bytes, {
      headers: {
        "Content-Type": imageTypes[extension],
        "Cache-Control": "private, no-store",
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
