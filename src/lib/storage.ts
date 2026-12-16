import "server-only";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { isImageFilename } from "@/lib/image";

const contentTypes: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
};

function screenshotPath(filename: string) {
  if (!isImageFilename(filename)) {
    throw new Error("Invalid screenshot filename.");
  }
  const directory =
    process.env.SCREENSHOT_STORAGE_DIR || path.join(process.cwd(), "uploads");
  return path.join(/*turbopackIgnore: true*/ directory, filename);
}

export async function uploadScreenshot(filename: string, file: File) {
  const filePath = screenshotPath(filename);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, new Uint8Array(await file.arrayBuffer()), {
    flag: "wx",
  });
}

export async function downloadScreenshot(filename: string) {
  const filePath = screenshotPath(filename);
  const bytes = await readFile(/*turbopackIgnore: true*/ filePath);
  const extension = path.extname(filename).slice(1);
  return new Blob([new Uint8Array(bytes)], {
    type: contentTypes[extension],
  });
}

export async function deleteScreenshot(filename: string) {
  try {
    await unlink(screenshotPath(filename));
  } catch (error) {
    if (
      !(error instanceof Error && "code" in error && error.code === "ENOENT")
    ) {
      throw error;
    }
  }
}
