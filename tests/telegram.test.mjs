import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  downloadTelegramImage,
  TelegramFileTooLarge,
  telegramImageUpdate,
  validTelegramSecret,
} from "../src/lib/telegram.ts";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

const update = {
  update_id: 123,
  message: {
    message_id: 5,
    chat: { id: -100123, type: "supergroup" },
    photo: [{ file_id: "small" }, { file_id: "large", file_size: 100 }],
  },
};

test("authenticates the webhook secret and restricts images to the configured group", () => {
  assert.equal(validTelegramSecret("correct", "correct"), true);
  assert.equal(validTelegramSecret("wrong", "correct"), false);
  assert.equal(validTelegramSecret(null, ""), false);
  assert.equal(telegramImageUpdate(update, "-100123").fileId, "large");
  assert.equal(telegramImageUpdate(update, "-100999"), null);
  assert.equal(
    telegramImageUpdate(
      {
        ...update,
        message: { ...update.message, chat: { id: -100123, type: "private" } },
      },
      "-100123",
    ),
    null,
  );
  assert.equal(telegramImageUpdate({ update_id: 123 }, "-100123"), null);
});

test("accepts image documents but ignores other attachments", () => {
  const message = {
    ...update.message,
    photo: undefined,
    document: { file_id: "doc", mime_type: "image/png" },
  };
  assert.equal(
    telegramImageUpdate({ ...update, message }, "-100123").mimeType,
    "image/png",
  );
  message.document.mime_type = "application/pdf";
  assert.equal(telegramImageUpdate({ ...update, message }, "-100123"), null);
});

test("downloads Telegram files with a bounded stream and rejects unsafe paths", async () => {
  let path = "photos/file_1.jpg";
  globalThis.fetch = async (url) => {
    if (url.endsWith("/getFile")) {
      return Response.json({ ok: true, result: { file_path: path } });
    }
    assert.match(url, /\/photos\/file_1\.jpg$/);
    return new Response(new Uint8Array([1, 2, 3]));
  };
  assert.deepEqual(
    await downloadTelegramImage("123:token", "file", 3),
    Buffer.from([1, 2, 3]),
  );
  await assert.rejects(
    downloadTelegramImage("123:token", "file", 2),
    TelegramFileTooLarge,
  );
  path = "../file.jpg";
  await assert.rejects(
    downloadTelegramImage("123:token", "file", 3),
    /invalid file path/,
  );
});
