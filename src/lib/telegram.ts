import { Buffer } from "node:buffer";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";

const telegramPhoto = z.object({
  file_id: z.string().min(1),
  file_size: z.number().int().nonnegative().optional(),
});

const updateSchema = z.object({
  update_id: z.number().int().nonnegative().safe(),
  message: z
    .object({
      message_id: z.number().int().positive().safe(),
      chat: z.object({
        id: z.number().int().safe(),
        type: z.string(),
      }),
      photo: z.array(telegramPhoto).optional(),
      document: telegramPhoto
        .extend({ mime_type: z.string().optional() })
        .optional(),
    })
    .optional(),
});

export function validTelegramSecret(actual: string | null, expected: string) {
  if (!actual || !expected) return false;
  const left = Buffer.from(actual);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function telegramImageUpdate(value: unknown, allowedChatId: string) {
  const parsed = updateSchema.safeParse(value);
  if (!parsed.success) return null;
  const { update_id, message } = parsed.data;
  if (
    !message ||
    !["group", "supergroup"].includes(message.chat.type) ||
    String(message.chat.id) !== allowedChatId
  ) {
    return null;
  }
  const photo = message.photo?.at(-1);
  if (photo) {
    return {
      updateId: String(update_id),
      messageId: message.message_id,
      chatId: message.chat.id,
      fileId: photo.file_id,
      size: photo.file_size,
      mimeType: "image/jpeg",
    };
  }
  const document = message.document;
  if (
    document?.mime_type &&
    ["image/jpeg", "image/png", "image/webp", "image/gif"].includes(
      document.mime_type,
    )
  ) {
    return {
      updateId: String(update_id),
      messageId: message.message_id,
      chatId: message.chat.id,
      fileId: document.file_id,
      size: document.file_size,
      mimeType: document.mime_type,
    };
  }
  return null;
}

const fileResponse = z.object({
  ok: z.literal(true),
  result: z.object({
    file_path: z.string().min(1),
    file_size: z.number().int().nonnegative().optional(),
  }),
});

export class TelegramFileTooLarge extends Error {}

async function telegramRequest(url: string, init?: RequestInit) {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
  } catch {
    // Fetch errors can include the bot token from the URL.
    throw new Error("Telegram request failed.");
  }
}

export async function downloadTelegramImage(
  token: string,
  fileId: string,
  maximumBytes: number,
) {
  const response = await telegramRequest(
    `https://api.telegram.org/bot${token}/getFile`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file_id: fileId }),
    },
  );
  if (!response.ok) throw new Error("Telegram getFile failed.");
  const data = fileResponse.safeParse(await response.json());
  if (!data.success) throw new Error("Telegram returned invalid file details.");
  if (data.data.result.file_size && data.data.result.file_size > maximumBytes) {
    throw new TelegramFileTooLarge();
  }
  const segments = data.data.result.file_path.split("/");
  if (
    segments.some((segment) => !segment || segment === "." || segment === "..")
  ) {
    throw new Error("Telegram returned an invalid file path.");
  }
  const filePath = segments.map(encodeURIComponent).join("/");
  const image = await telegramRequest(
    `https://api.telegram.org/file/bot${token}/${filePath}`,
  );
  if (!image.ok || !image.body)
    throw new Error("Telegram file download failed.");
  const reader = image.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximumBytes) {
        await reader.cancel();
        throw new TelegramFileTooLarge();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, size);
}

export async function sendTelegramReply(
  token: string,
  chatId: number,
  messageId: number,
  text: string,
) {
  const response = await telegramRequest(
    `https://api.telegram.org/bot${token}/sendMessage`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        reply_parameters: { message_id: messageId },
      }),
    },
  );
  if (!response.ok) throw new Error("Telegram reply failed.");
  const result = z
    .object({ ok: z.literal(true) })
    .safeParse(await response.json());
  if (!result.success) throw new Error("Telegram reply failed.");
}
