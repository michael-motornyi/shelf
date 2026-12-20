import { Prisma } from "@prisma/client";
import { MAX_IMAGE_BYTES } from "@/lib/image";
import { saveMovieChoice } from "@/lib/movie-choice";
import {
  type MovieChoice,
  movieChoiceButtons,
  movieImportMessage,
} from "@/lib/movie-import";
import { prisma } from "@/lib/prisma";
import { processScreenshot } from "@/lib/screenshot";
import {
  answerTelegramChoice,
  downloadTelegramImage,
  sendTelegramReply,
  TelegramFileTooLarge,
  telegramChoiceUpdate,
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
  const choiceUpdate = telegramChoiceUpdate(body, chatId);
  if (choiceUpdate) {
    try {
      const tmdbToken = process.env.TMDB_READ_ACCESS_TOKEN;
      if (!tmdbToken) throw new Error("TMDB_READ_ACCESS_TOKEN is required.");
      const result = await saveMovieChoice(
        choiceUpdate.choiceId,
        choiceUpdate.tmdbId,
        tmdbToken,
      );
      const message =
        result.status === "added"
          ? `Added to the shelf: ${result.title}`
          : result.status === "existing"
            ? `Already on the shelf: ${result.title}`
            : result.status === "unverified"
              ? "Could not verify an English title."
              : result.status === "invalid"
                ? "Invalid movie choice."
                : "This choice has already been handled.";
      await answerTelegramChoice(token, choiceUpdate.callbackId, message);
      if (result.status === "added" || result.status === "existing")
        await sendTelegramReply(
          token,
          choiceUpdate.chatId,
          choiceUpdate.messageId,
          message,
        );
      return Response.json({ ok: true });
    } catch (error) {
      console.error("Telegram choice failed:", error);
      return Response.json(
        { error: "Telegram choice failed." },
        { status: 500 },
      );
    }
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
    let choices: MovieChoice[] = [];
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
      if (
        result.status === "added" ||
        result.status === "existing" ||
        result.status === "choose"
      ) {
        choices = result.choices;
        reply = movieImportMessage(
          result.titles,
          result.existing,
          result.rejected,
        );
        if (!reply && choices.length)
          reply = "Choose the matching movie below.";
      } else if (result.status === "other") {
        reply = "I couldn't identify a movie or series in this image.";
      } else if (result.status === "failed") {
        // Validation errors occur before processScreenshot records the update.
        if (!result.screenshotId) {
          await prisma.telegramUpdate.create({ data: { id: update.updateId } });
        }
        reply = `Could not add this image: ${result.error}`;
      } else {
        throw new Error("Unexpected screenshot result.");
      }
    } catch (error) {
      if (!(error instanceof TelegramFileTooLarge)) throw error;
      await prisma.telegramUpdate.create({ data: { id: update.updateId } });
      reply = "Image must be no larger than 20 MB.";
    }
    try {
      await sendTelegramReply(token, update.chatId, update.messageId, reply);
      for (const choice of choices) {
        await sendTelegramReply(
          token,
          update.chatId,
          update.messageId,
          `Choose the matching title for: ${choice.title}`,
          movieChoiceButtons(choice),
        );
      }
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
