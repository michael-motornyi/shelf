import { z } from "zod";
import { requireApiAccess } from "@/lib/access";
import { processUploadedScreenshot } from "@/lib/screenshot";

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
    .object({ screenshotId: z.string().min(1) })
    .strict()
    .safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Invalid screenshot ID." }, { status: 400 });
  }
  try {
    return Response.json(
      await processUploadedScreenshot(parsed.data.screenshotId),
    );
  } catch (error) {
    console.error("Screenshot upload failed:", error);
    return Response.json(
      { error: "Upload failed. Check the server logs and try again." },
      { status: 500 },
    );
  }
}
