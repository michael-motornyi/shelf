import "server-only";
import type { StorageConfig } from "./telegram-storage";

export function telegramStorageConfig(): StorageConfig {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key)
    throw new Error("Telegram screenshot storage is not configured.");
  return { url, key };
}
