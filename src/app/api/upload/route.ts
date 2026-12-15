import { NextResponse } from "next/server";
import { requireApiAccess } from "@/lib/access";
import { processScreenshot } from "@/lib/screenshot";

export async function POST(request: Request) {
  const denied = await requireApiAccess(request);
  if (denied) return denied;
  try {
    const formData = await request.formData();
    const files = formData
      .getAll("files")
      .filter((file): file is File => file instanceof File);
    if (!files.length)
      return NextResponse.json({ error: "No files provided" }, { status: 400 });

    const results = [];

    for (const file of files) {
      const result = await processScreenshot(file);
      results.push({ ...result, name: file.name });
    }

    return NextResponse.json({ results });
  } catch (error) {
    console.error("Screenshot upload failed:", error);
    return NextResponse.json(
      { error: "Upload failed. Check the server logs and try again." },
      { status: 500 },
    );
  }
}
