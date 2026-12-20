import { Buffer } from "node:buffer";
import {
  imageFilename,
  imageValidationError,
  MAX_IMAGE_BYTES,
} from "../../../src/lib/image.ts";
import {
  movieChoiceButtons,
  movieChoiceCandidatesSchema,
  movieImportMessage,
} from "../../../src/lib/movie-import.ts";
import {
  type ParsedResult,
  parseScreenshot,
} from "../../../src/lib/parsers/registry.ts";
import {
  answerTelegramChoice,
  downloadTelegramImage,
  sendTelegramReply,
  TelegramFileTooLarge,
  telegramChoiceUpdate,
  telegramImageUpdate,
  validTelegramSecret,
} from "../../../src/lib/telegram.ts";
import {
  deleteTelegramScreenshot,
  type StorageConfig,
  TELEGRAM_IMAGE_PREFIX,
  uploadTelegramScreenshot,
} from "../../../src/lib/telegram-storage.ts";
import { resolveTmdbEnglishTitle } from "../../../src/lib/tmdb.ts";
import { VisionError } from "../../../src/lib/vision.ts";

type Config = StorageConfig & { token: string; secret: string; chatId: string };
type Dependencies = {
  parse: (image: string) => Promise<ParsedResult>;
  download: typeof downloadTelegramImage;
  reply: typeof sendTelegramReply;
  answer: typeof answerTelegramChoice;
};

function apiHeaders(config: Config) {
  return {
    apikey: config.key,
    ...(config.key.startsWith("sb_secret_")
      ? {}
      : { Authorization: `Bearer ${config.key}` }),
    "Content-Type": "application/json",
  };
}

async function alreadyProcessed(config: Config, id: string) {
  const url = new URL("/rest/v1/TelegramUpdate", config.url);
  url.searchParams.set("id", `eq.${id}`);
  url.searchParams.set("select", "id");
  const response = await fetch(url, {
    headers: apiHeaders(config),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok)
    throw new Error(`Telegram update lookup failed (${response.status}).`);
  const result: unknown = await response.json();
  if (!Array.isArray(result))
    throw new Error("Invalid Telegram update lookup.");
  return result.length > 0;
}

async function saveResult(config: Config, data: Record<string, unknown>) {
  const response = await fetch(
    new URL("/rest/v1/rpc/save_verified_telegram_screenshot", config.url),
    {
      method: "POST",
      headers: apiHeaders(config),
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(30_000),
    },
  );
  if (!response.ok)
    throw new Error(`Telegram update save failed (${response.status}).`);
  const result: unknown = await response.json();
  if (
    !result ||
    typeof result !== "object" ||
    !("saved" in result) ||
    typeof result.saved !== "boolean" ||
    !("added" in result) ||
    !Array.isArray(result.added) ||
    !result.added.every((title) => typeof title === "string") ||
    !("existing" in result) ||
    !Array.isArray(result.existing) ||
    !result.existing.every((title) => typeof title === "string")
  )
    throw new Error("Invalid Telegram update save response.");
  return {
    saved: result.saved,
    added: result.added,
    existing: result.existing,
  };
}

export function createTelegramHandler(
  config: Config,
  dependencies: Dependencies = {
    parse: parseScreenshot,
    download: downloadTelegramImage,
    reply: sendTelegramReply,
    answer: answerTelegramChoice,
  },
) {
  return async (request: Request) => {
    if (request.method !== "POST")
      return Response.json({ error: "Method not allowed." }, { status: 405 });
    if (
      !config.token ||
      !/^[A-Za-z0-9_-]{1,256}$/.test(config.secret) ||
      !/^-\d+$/.test(config.chatId) ||
      !config.url ||
      !config.key
    )
      return Response.json(
        { error: "Telegram is not configured." },
        { status: 503 },
      );
    if (
      !validTelegramSecret(
        request.headers.get("x-telegram-bot-api-secret-token"),
        config.secret,
      )
    )
      return Response.json({ error: "Unauthorized." }, { status: 401 });

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return Response.json({ error: "Invalid JSON." }, { status: 400 });
    }
    const choiceUpdate = telegramChoiceUpdate(body, config.chatId);
    if (choiceUpdate) {
      try {
        const url = new URL("/rest/v1/MovieChoice", config.url);
        url.searchParams.set("id", `eq.${choiceUpdate.choiceId}`);
        url.searchParams.set("select", "id,candidates");
        const response = await fetch(url, {
          headers: apiHeaders(config),
          signal: AbortSignal.timeout(30_000),
        });
        if (!response.ok)
          throw new Error(`Movie choice lookup failed (${response.status}).`);
        const rows: unknown = await response.json();
        if (!Array.isArray(rows) || rows.length > 1)
          throw new Error("Invalid movie choice lookup.");
        if (rows.length === 0) {
          await dependencies.answer(
            config.token,
            choiceUpdate.callbackId,
            "This choice has already been handled.",
          );
          return Response.json({ ok: true });
        }
        const candidates = movieChoiceCandidatesSchema.parse(
          rows[0].candidates,
        );
        const candidate = candidates.find(
          (item) => item.tmdbId === choiceUpdate.tmdbId,
        );
        if (!candidate) {
          await dependencies.answer(
            config.token,
            choiceUpdate.callbackId,
            "Invalid movie choice.",
          );
          return Response.json({ ok: true });
        }
        const token = process.env.TMDB_READ_ACCESS_TOKEN;
        if (!token)
          throw new Error(
            "TMDB_READ_ACCESS_TOKEN is required to verify English titles.",
          );
        const movie = await resolveTmdbEnglishTitle(
          { ...candidate, releaseYear: null },
          token,
        );
        if (!movie) {
          await dependencies.answer(
            config.token,
            choiceUpdate.callbackId,
            "Could not verify an English title.",
          );
          return Response.json({ ok: true });
        }
        const saved = await fetch(
          new URL("/rest/v1/rpc/save_telegram_movie_choice", config.url),
          {
            method: "POST",
            headers: apiHeaders(config),
            body: JSON.stringify({
              p_update_id: choiceUpdate.updateId,
              p_choice_id: choiceUpdate.choiceId,
              p_movie: { id: crypto.randomUUID(), ...movie },
            }),
            signal: AbortSignal.timeout(30_000),
          },
        );
        if (!saved.ok)
          throw new Error(`Movie choice save failed (${saved.status}).`);
        const result: unknown = await saved.json();
        if (
          !result ||
          typeof result !== "object" ||
          !("status" in result) ||
          !["added", "existing", "duplicate", "expired"].includes(
            String(result.status),
          )
        )
          throw new Error("Invalid movie choice save response.");
        const message =
          result.status === "added"
            ? `Added to the shelf: ${movie.title}`
            : result.status === "existing"
              ? `Already on the shelf: ${movie.title}`
              : "This choice has already been handled.";
        await dependencies.answer(
          config.token,
          choiceUpdate.callbackId,
          message,
        );
        if (result.status === "added" || result.status === "existing") {
          await dependencies.reply(
            config.token,
            choiceUpdate.chatId,
            choiceUpdate.messageId,
            message,
          );
        }
        return Response.json({ ok: true });
      } catch (error) {
        console.error("Telegram choice failed:", error);
        return Response.json(
          { error: "Telegram choice failed." },
          { status: 500 },
        );
      }
    }
    const update = telegramImageUpdate(body, config.chatId);
    if (!update) return Response.json({ ok: true });

    try {
      if (await alreadyProcessed(config, update.updateId))
        return Response.json({ ok: true });

      let filename: string | undefined;
      let parsed: ParsedResult | undefined;
      let processingError: string | undefined;
      let reply: string;
      try {
        if (update.size && update.size > MAX_IMAGE_BYTES)
          throw new TelegramFileTooLarge();
        const bytes = await dependencies.download(
          config.token,
          update.fileId,
          MAX_IMAGE_BYTES,
        );
        const validation = imageValidationError(
          update.mimeType,
          bytes.byteLength,
        );
        if (validation) {
          processingError = validation;
        } else {
          try {
            parsed = await dependencies.parse(
              `data:${update.mimeType};base64,${Buffer.from(bytes).toString("base64")}`,
            );
          } catch (error) {
            console.error("Screenshot processing failed:", error);
            processingError =
              error instanceof VisionError
                ? error.message
                : "Processing failed. Check the server logs and try again.";
          }
          filename = imageFilename(update.mimeType);
          await uploadTelegramScreenshot(
            config,
            filename,
            new Blob([new Uint8Array(bytes)], { type: update.mimeType }),
          );
        }
        if (
          parsed?.category === "MOVIE" &&
          parsed.items.length === 0 &&
          parsed.ambiguous.length === 0
        ) {
          processingError = `Could not verify an English title for: ${parsed.rejected.join(", ")}.`;
        }
        reply = processingError
          ? `Could not add this image: ${processingError}`
          : "I couldn't identify a movie or series in this image.";
      } catch (error) {
        if (!(error instanceof TelegramFileTooLarge)) throw error;
        reply = "Image must be no larger than 20 MB.";
      }

      const movies = parsed?.category === "MOVIE" ? parsed.items : [];
      const choices =
        parsed?.category === "MOVIE"
          ? parsed.ambiguous.map((choice) => ({
              id: crypto.randomUUID(),
              ...choice,
            }))
          : [];
      const saved = await saveResult(config, {
        p_update_id: update.updateId,
        p_screenshot_id: filename ? crypto.randomUUID() : null,
        p_image_url: filename ? `${TELEGRAM_IMAGE_PREFIX}${filename}` : null,
        p_category: parsed?.category ?? "UNKNOWN",
        p_status: processingError ? "FAILED" : "PROCESSED",
        p_movies: movies.map((movie) => ({
          id: crypto.randomUUID(),
          ...movie,
        })),
        p_choices: choices,
      });
      if (!saved.saved) {
        if (filename) {
          try {
            await deleteTelegramScreenshot(config, filename);
          } catch (error) {
            console.error(
              "Could not remove duplicate Telegram screenshot:",
              error,
            );
          }
        }
        return Response.json({ ok: true });
      }
      if (parsed?.category === "MOVIE" && !processingError) {
        reply = movieImportMessage(
          saved.added,
          saved.existing,
          parsed.rejected,
        );
        if (!reply && choices.length)
          reply = "Choose the matching movie below.";
      }
      try {
        await dependencies.reply(
          config.token,
          update.chatId,
          update.messageId,
          reply,
        );
        for (const choice of choices) {
          await dependencies.reply(
            config.token,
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
      console.error("Telegram update failed:", error);
      return Response.json(
        { error: "Telegram update failed." },
        { status: 500 },
      );
    }
  };
}
