const extensions: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

export function imageValidationError(type: string, size: number) {
  if (!Object.hasOwn(extensions, type)) {
    return "Unsupported image format. Use JPEG, PNG, WebP, or GIF.";
  }
  if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_IMAGE_BYTES) {
    return "Image must be non-empty and no larger than 20 MB.";
  }
  return null;
}

export function imageFilename(type: string) {
  const extension = extensions[type];
  if (!Object.hasOwn(extensions, type))
    throw new Error("Unsupported image format.");
  return `${crypto.randomUUID()}.${extension}`;
}

export function isImageFilename(filename: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|gif)$/.test(
    filename,
  );
}
