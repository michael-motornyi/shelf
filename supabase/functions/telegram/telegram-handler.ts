import { Buffer } from "node:buffer";
import {
  imageFilename,
  imageValidationError,
  MAX_IMAGE_BYTES,
} from "../../../src/lib/image.ts";
import {
  type ParsedResult,
  parseScreenshot,
} from "../../../src/lib/parsers/registry.ts";
import {
  downloadTelegramImage,
  sendTelegramReply,
  TelegramFileTooLarge,
  telegramImageUpdate,
  validTelegramSecret,
} from "../../../src/lib/telegram.ts";
import {
  deleteTelegramScreenshot,
  type StorageConfig,
  TELEGRAM_IMAGE_PREFIX,
  uploadTelegramScreenshot,
} from "../../../src/lib/telegram-storage.ts";
import { VisionError } from "../../../src/lib/vision.ts";

type Config = StorageConfig & { token: string; secret: string; chatId: string };
type Dependencies = {
  parse: (image: string) => Promise<ParsedResult>;
  download: typeof downloadTelegramImage;
  reply: typeof sendTelegramReply;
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
    new URL("/rest/v1/rpc/save_telegram_screenshot", config.url),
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
  if (typeof result !== "boolean")
    throw new Error("Invalid Telegram update save response.");
  return result;
}

export function createTelegramHandler(
  config: Config,
  dependencies: Dependencies = {
    parse: parseScreenshot,
    download: downloadTelegramImage,
    reply: sendTelegramReply,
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
        reply = processingError
          ? `Could not add this image: ${processingError}`
          : parsed?.category === "MOVIE"
            ? `Added to the shelf: ${parsed.item.title}`
            : "I couldn't identify a movie or series in this image.";
      } catch (error) {
        if (!(error instanceof TelegramFileTooLarge)) throw error;
        reply = "Image must be no larger than 20 MB.";
      }

      const movie = parsed?.category === "MOVIE" ? parsed.item : undefined;
      const saved = await saveResult(config, {
        p_update_id: update.updateId,
        p_screenshot_id: filename ? crypto.randomUUID() : null,
        p_image_url: filename ? `${TELEGRAM_IMAGE_PREFIX}${filename}` : null,
        p_category: movie ? "MOVIE" : parsed ? "OTHER" : "UNKNOWN",
        p_status: processingError ? "FAILED" : "PROCESSED",
        p_movie_id: movie ? crypto.randomUUID() : null,
        p_title: movie?.title ?? null,
        p_release_year: movie?.releaseYear ?? null,
        p_media_type: movie?.mediaType ?? null,
      });
      if (!saved) {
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
      try {
        await dependencies.reply(
          config.token,
          update.chatId,
          update.messageId,
          reply,
        );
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
