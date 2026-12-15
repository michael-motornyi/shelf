import { readFile } from "node:fs/promises";

export async function localImageDataUrl(imagePath: string) {
  const bytes = await readFile(imagePath);
  const extension = imagePath.split(".").pop()?.toLowerCase();
  const mime =
    extension === "png"
      ? "image/png"
      : extension === "jpg" || extension === "jpeg"
        ? "image/jpeg"
        : extension === "webp"
          ? "image/webp"
          : extension === "gif"
            ? "image/gif"
            : "application/octet-stream";
  return `data:${mime};base64,${bytes.toString("base64")}`;
}
