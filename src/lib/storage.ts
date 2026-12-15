import "server-only";
import { createClient } from "@supabase/supabase-js";

function screenshots() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    throw new Error("Supabase Storage is not configured.");
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  }).storage.from("screenshots");
}

export async function createScreenshotUploadUrl(filename: string) {
  const { data, error } = await screenshots().createSignedUploadUrl(filename);
  if (error) throw error;
  return data.signedUrl;
}

export async function uploadScreenshot(filename: string, file: File) {
  const { error } = await screenshots().upload(filename, file, {
    contentType: file.type,
  });
  if (error) throw error;
}

export async function downloadScreenshot(filename: string) {
  const { data, error } = await screenshots().download(filename);
  if (error) throw error;
  return data;
}

export async function screenshotDownloadUrl(filename: string) {
  const { data, error } = await screenshots().createSignedUrl(filename, 60);
  if (error) throw error;
  return data.signedUrl;
}

export async function deleteScreenshot(filename: string) {
  const { error } = await screenshots().remove([filename]);
  if (error) throw error;
}
