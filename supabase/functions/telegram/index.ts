import { createTelegramHandler } from "./telegram-handler.ts";

const secretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
const key = secretKeys
  ? JSON.parse(secretKeys).default
  : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

Deno.serve(
  createTelegramHandler({
    token: Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "",
    secret: Deno.env.get("TELEGRAM_WEBHOOK_SECRET") ?? "",
    chatId: Deno.env.get("TELEGRAM_CHAT_ID") ?? "",
    url: Deno.env.get("SUPABASE_URL") ?? "",
    key: typeof key === "string" ? key : "",
  }),
);
