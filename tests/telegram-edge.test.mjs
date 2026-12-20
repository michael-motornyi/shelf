import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  deleteTelegramScreenshot,
  downloadTelegramScreenshot,
} from "../src/lib/telegram-storage.ts";
import { createTelegramHandler } from "../supabase/functions/telegram/telegram-handler.ts";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

const config = {
  token: "123:test",
  secret: "test-secret",
  chatId: "-123",
  url: "https://example.test",
  key: "sb_secret_test",
};
const update = {
  update_id: 1,
  message: {
    message_id: 2,
    chat: { id: -123, type: "group" },
    photo: [{ file_id: "photo" }],
  },
};
function post(body = update, secret = config.secret) {
  return new Request("https://example.test/webhook", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-telegram-bot-api-secret-token": secret,
    },
    body: JSON.stringify(body),
  });
}
function setup({
  duplicate = false,
  saveResult = true,
  failure = false,
  parse,
} = {}) {
  const saved = [];
  const uploads = [];
  const deletions = [];
  const replies = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    assert.equal(init.headers.apikey, config.key);
    assert.equal(init.headers.Authorization, undefined);
    if (url.pathname === "/rest/v1/TelegramUpdate") {
      return Response.json(duplicate ? [{ id: "1" }] : []);
    }
    if (url.pathname === "/rest/v1/rpc/save_telegram_screenshot") {
      saved.push(JSON.parse(init.body));
      return failure
        ? Response.json({ error: "database unavailable" }, { status: 503 })
        : Response.json(saveResult);
    }
    if (url.pathname.startsWith("/storage/v1/object/")) {
      if (init.method === "DELETE") {
        deletions.push(url.pathname);
        return Response.json({});
      }
      uploads.push(url.pathname);
      return Response.json({});
    }
    throw new Error(`Unexpected request: ${url.pathname}`);
  };
  const handler = createTelegramHandler(config, {
    download: async () => Buffer.from("image"),
    parse:
      parse ??
      (async () => ({
        category: "MOVIE",
        item: { title: "Test Film", releaseYear: 2020, mediaType: "MOVIE" },
      })),
    reply: async (...args) => replies.push(args[3]),
  });
  return { handler, saved, uploads, deletions, replies };
}

test("authenticates, ignores other groups, and saves an image and reply", async () => {
  const { handler, saved, uploads, replies } = setup();
  assert.equal((await handler(post(update, "wrong"))).status, 401);
  const other = {
    ...update,
    message: { ...update.message, chat: { id: -999, type: "group" } },
  };
  assert.equal((await handler(post(other))).status, 200);
  assert.equal(saved.length, 0);
  assert.equal((await handler(post())).status, 200);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].p_update_id, "1");
  assert.equal(saved[0].p_title, "Test Film");
  assert.match(saved[0].p_image_url, /^\/telegram-uploads\/[a-f0-9-]+\.jpg$/);
  assert.equal(uploads.length, 1);
  assert.deepEqual(replies, ["Added to the shelf: Test Film"]);
});

test("deduplicates retries and cleans up an image from concurrent deliveries", async () => {
  const existing = setup({ duplicate: true });
  assert.equal((await existing.handler(post())).status, 200);
  assert.equal(existing.uploads.length, 0);
  const concurrent = setup({ saveResult: false });
  assert.equal((await concurrent.handler(post())).status, 200);
  assert.equal(concurrent.deletions.length, 1);
  assert.equal(concurrent.replies.length, 0);
});

test("records an oversized image without uploading it", async () => {
  const { handler, saved, uploads, replies } = setup();
  const large = {
    ...update,
    message: {
      ...update.message,
      photo: [{ file_id: "photo", file_size: 20 * 1024 * 1024 + 1 }],
    },
  };
  assert.equal((await handler(post(large))).status, 200);
  assert.equal(saved[0].p_screenshot_id, null);
  assert.equal(uploads.length, 0);
  assert.match(replies[0], /20 MB/);
});

test("database failure is retried rather than acknowledged", async () => {
  const { handler, replies, deletions } = setup({ failure: true });
  assert.equal((await handler(post())).status, 500);
  assert.equal(replies.length, 0);
  assert.equal(deletions.length, 0);
});

test("records failed recognition and notifies the group", async () => {
  const { handler, saved, uploads, replies } = setup({
    parse: async () => {
      throw new Error("provider details should not be shared");
    },
  });
  assert.equal((await handler(post())).status, 200);
  assert.equal(saved[0].p_status, "FAILED");
  assert.equal(saved[0].p_title, null);
  assert.equal(uploads.length, 1);
  assert.match(replies[0], /Processing failed/);
  assert.doesNotMatch(replies[0], /provider details/);
});

test("private screenshot storage handles reads, deletion, and errors", async () => {
  const filename = "12345678-1234-1234-1234-123456789abc.png";
  globalThis.fetch = async (_url, init) => {
    assert.equal(init.headers.apikey, config.key);
    assert.equal(init.headers.Authorization, undefined);
    return init.method === "DELETE"
      ? new Response(null, { status: 404 })
      : new Response("image", { headers: { "content-type": "image/png" } });
  };
  const image = await downloadTelegramScreenshot(config, filename);
  assert.equal(image.type, "image/png");
  await deleteTelegramScreenshot(config, filename);
  await assert.rejects(
    downloadTelegramScreenshot(config, "../secret"),
    /Invalid screenshot/,
  );
});
