import { isImageFilename } from "./image.ts";

export const TELEGRAM_IMAGE_BUCKET = "shelf-telegram-screenshots";
export const TELEGRAM_IMAGE_PREFIX = "/telegram-uploads/";

export type StorageConfig = { url: string; key: string };

function objectUrl(config: StorageConfig, filename: string) {
  if (!isImageFilename(filename))
    throw new Error("Invalid screenshot filename.");
  return `${config.url.replace(/\/$/, "")}/storage/v1/object/${TELEGRAM_IMAGE_BUCKET}/${filename}`;
}

function headers(config: StorageConfig): Record<string, string> {
  return config.key.startsWith("sb_secret_")
    ? { apikey: config.key }
    : { apikey: config.key, Authorization: `Bearer ${config.key}` };
}

export async function uploadTelegramScreenshot(
  config: StorageConfig,
  filename: string,
  image: Blob,
) {
  const response = await fetch(objectUrl(config, filename), {
    method: "POST",
    headers: { ...headers(config), "Content-Type": image.type },
    body: image,
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok)
    throw new Error(`Screenshot upload failed (${response.status}).`);
}

export async function downloadTelegramScreenshot(
  config: StorageConfig,
  filename: string,
) {
  const response = await fetch(objectUrl(config, filename), {
    headers: headers(config),
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 404) return null;
  if (!response.ok)
    throw new Error(`Screenshot download failed (${response.status}).`);
  return response.blob();
}

export async function deleteTelegramScreenshot(
  config: StorageConfig,
  filename: string,
) {
  const response = await fetch(objectUrl(config, filename), {
    method: "DELETE",
    headers: headers(config),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok && response.status !== 404)
    throw new Error(`Screenshot deletion failed (${response.status}).`);
}
