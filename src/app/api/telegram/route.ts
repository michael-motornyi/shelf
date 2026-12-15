import { Prisma } from "@prisma/client";
import { MAX_IMAGE_BYTES } from "@/lib/image";
import { prisma } from "@/lib/prisma";
import { processScreenshot } from "@/lib/screenshot";
import {
  downloadTelegramImage,
  sendTelegramReply,
  TelegramFileTooLarge,
  telegramImageUpdate,
  validTelegramSecret,
} from "@/lib/telegram";

export async function POST(request: Request) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (
    !token ||
    !secret ||
    !/^[A-Za-z0-9_-]{1,256}$/.test(secret) ||
    !chatId ||
    !/^-\d+$/.test(chatId)
  ) {
    return Response.json(
      { error: "Telegram is not configured." },
      { status: 503 },
    );
  }
  if (
    !validTelegramSecret(
      request.headers.get("x-telegram-bot-api-secret-token"),
      secret,
    )
  ) {
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const update = telegramImageUpdate(body, chatId);
  if (!update) return Response.json({ ok: true });

  try {
    if (
      await prisma.telegramUpdate.findUnique({ where: { id: update.updateId } })
    ) {
      return Response.json({ ok: true });
    }

    let reply: string;
    try {
      if (update.size && update.size > MAX_IMAGE_BYTES) {
        throw new TelegramFileTooLarge();
      }
      const bytes = await downloadTelegramImage(
        token,
        update.fileId,
        MAX_IMAGE_BYTES,
      );
      const file = new File([bytes], "telegram-image", {
        type: update.mimeType,
      });
      const result = await processScreenshot(file, update.updateId);
      if (result.status === "duplicate") return Response.json({ ok: true });
      if (result.status === "added") {
        reply = `Added to the shelf: ${result.title}`;
      } else if (result.status === "other") {
        reply = "I couldn't identify a movie or series in this image.";
      } else {
        // Validation errors occur before processScreenshot records the update.
        if (!result.screenshotId) {
          await prisma.telegramUpdate.create({ data: { id: update.updateId } });
        }
        reply = `Could not add this image: ${result.error}`;
      }
    } catch (error) {
      if (!(error instanceof TelegramFileTooLarge)) throw error;
      await prisma.telegramUpdate.create({ data: { id: update.updateId } });
      reply = "Image must be no larger than 20 MB.";
    }
    try {
      await sendTelegramReply(token, update.chatId, update.messageId, reply);
    } catch (error) {
      console.error("Could not send Telegram reply:", error);
    }
    return Response.json({ ok: true });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002" &&
      (await prisma.telegramUpdate.findUnique({
        where: { id: update.updateId },
      }))
    ) {
      return Response.json({ ok: true });
    }
    console.error("Telegram update failed:", error);
    return Response.json({ error: "Telegram update failed." }, { status: 500 });
  }
}
