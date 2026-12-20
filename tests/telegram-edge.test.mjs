import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { sendTelegramReply } from "../src/lib/telegram.ts";
import {
  deleteTelegramScreenshot,
  downloadTelegramScreenshot,
} from "../src/lib/telegram-storage.ts";
import { createTelegramHandler } from "../supabase/functions/telegram/telegram-handler.ts";

const originalFetch = globalThis.fetch;
const originalToken = process.env.TMDB_READ_ACCESS_TOKEN;
afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalToken === undefined) delete process.env.TMDB_READ_ACCESS_TOKEN;
  else process.env.TMDB_READ_ACCESS_TOKEN = originalToken;
});

const config = {
  token: "123:test",
  secret: "test-secret",
  chatId: "-123",
  url: "https://example.test",
  key: "sb_secret_test",
};

test("sends selectable Telegram buttons with links to title details", async () => {
  let payload;
  globalThis.fetch = async (_url, init) => {
    payload = JSON.parse(init.body);
    return Response.json({ ok: true });
  };
  await sendTelegramReply("token", -123, 2, "Choose", [
    {
      text: "Mr. K (2025)",
      callbackData: "choice:00000000-0000-4000-8000-000000000001:1242669",
      detailsUrl: "https://www.themoviedb.org/movie/1242669",
    },
  ]);
  assert.deepEqual(payload.reply_markup.inline_keyboard[0], [
    {
      text: "Mr. K (2025)",
      callback_data: "choice:00000000-0000-4000-8000-000000000001:1242669",
    },
    { text: "Details", url: "https://www.themoviedb.org/movie/1242669" },
  ]);
});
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
  existingTitles = [],
  failure = false,
  parse,
} = {}) {
  const saved = [];
  const uploads = [];
  const deletions = [];
  const replies = [];
  const buttons = [];
  const answers = [];
  let choices = [];
  const selections = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    if (url.hostname === "api.themoviedb.org") {
      const id = Number(url.pathname.split("/")[3]);
      if (url.pathname.endsWith("/translations"))
        return Response.json({
          id,
          translations: [
            { iso_639_1: "en", iso_3166_1: "US", data: { title: "Mr. K" } },
          ],
        });
      if (url.pathname.endsWith("/alternative_titles"))
        return Response.json({ id, titles: [] });
      return Response.json({
        id,
        title: "Mr. K",
        original_title: "Mr. K",
        original_language: "en",
        release_date: "2025-01-16",
      });
    }
    assert.equal(init.headers.apikey, config.key);
    assert.equal(init.headers.Authorization, undefined);
    if (url.pathname === "/rest/v1/TelegramUpdate") {
      return Response.json(duplicate ? [{ id: "1" }] : []);
    }
    if (url.pathname === "/rest/v1/rpc/save_verified_telegram_screenshot") {
      const data = JSON.parse(init.body);
      saved.push(data);
      choices = data.p_choices;
      return failure
        ? Response.json({ error: "database unavailable" }, { status: 503 })
        : Response.json({
            saved: saveResult,
            added: saveResult
              ? data.p_movies
                  .map((movie) => movie.title)
                  .filter((title) => !existingTitles.includes(title))
              : [],
            existing: saveResult ? existingTitles : [],
          });
    }
    if (url.pathname === "/rest/v1/MovieChoice") {
      const id = url.searchParams.get("id").slice(3);
      return Response.json(choices.filter((choice) => choice.id === id));
    }
    if (url.pathname === "/rest/v1/rpc/save_telegram_movie_choice") {
      const data = JSON.parse(init.body);
      selections.push(data);
      choices = choices.filter((choice) => choice.id !== data.p_choice_id);
      return Response.json({ status: "added" });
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
        items: [
          {
            title: "Test Film",
            releaseYear: 2020,
            mediaType: "MOVIE",
            tmdbId: 1,
            aliases: ["Test Film"],
          },
        ],
        rejected: [],
        ambiguous: [],
      })),
    reply: async (...args) => {
      replies.push(args[3]);
      buttons.push(args[4]);
    },
    answer: async (...args) => answers.push(args[2]),
  });
  return {
    handler,
    saved,
    uploads,
    deletions,
    replies,
    buttons,
    answers,
    selections,
  };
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
  assert.equal(saved[0].p_movies.length, 1);
  assert.equal(saved[0].p_movies[0].title, "Test Film");
  assert.match(saved[0].p_image_url, /^\/telegram-uploads\/[a-f0-9-]+\.jpg$/);
  assert.equal(uploads.length, 1);
  assert.deepEqual(replies, ["Added to the shelf: Test Film"]);
});

test("saves and reports every title from a screenshot in one update", async () => {
  const items = [
    {
      title: "The Innocent",
      releaseYear: 2021,
      mediaType: "TV_SHOW",
      tmdbId: 1,
      aliases: ["The Innocent"],
    },
    {
      title: "God's Crooked Lines",
      releaseYear: 2022,
      mediaType: "MOVIE",
      tmdbId: 2,
      aliases: ["God's Crooked Lines"],
    },
    {
      title: "Another Film",
      releaseYear: null,
      mediaType: "MOVIE",
      tmdbId: 3,
      aliases: ["Another Film"],
    },
  ];
  const { handler, saved, uploads, replies } = setup({
    parse: async () => ({
      category: "MOVIE",
      items,
      rejected: [],
      ambiguous: [],
    }),
  });
  assert.equal((await handler(post())).status, 200);
  assert.equal(uploads.length, 1);
  assert.deepEqual(
    saved[0].p_movies.map(({ id, ...movie }) => {
      assert.match(id, /^[\da-f-]{36}$/);
      return movie;
    }),
    items,
  );
  assert.equal(new Set(saved[0].p_movies.map((movie) => movie.id)).size, 3);
  assert.deepEqual(replies, [
    "Added to the shelf: The Innocent, God's Crooked Lines, Another Film",
  ]);
});

test("reports existing movies and unverified English titles without claiming they were added", async () => {
  const { handler, replies, saved } = setup({
    existingTitles: ["Proxies"],
    parse: async () => ({
      category: "MOVIE",
      items: [
        {
          title: "Proxies",
          releaseYear: 2026,
          mediaType: "MOVIE",
          tmdbId: 5,
          aliases: ["Proxies", "Від чужого імені"],
        },
      ],
      rejected: ["Невідомий фільм"],
      ambiguous: [],
    }),
  });
  assert.equal((await handler(post())).status, 200);
  assert.equal(saved[0].p_movies[0].tmdbId, 5);
  assert.equal(
    replies[0],
    "Already on the shelf: Proxies. Could not verify an English title for: Невідомий фільм",
  );
});

test("rejects a screenshot when no English title can be verified", async () => {
  const { handler, replies, saved } = setup({
    parse: async () => ({
      category: "MOVIE",
      items: [],
      rejected: ["Невідомий фільм"],
      ambiguous: [],
    }),
  });
  assert.equal((await handler(post())).status, 200);
  assert.equal(saved[0].p_status, "FAILED");
  assert.deepEqual(saved[0].p_movies, []);
  assert.match(replies[0], /Could not verify an English title/);
});

test("asks in Telegram and saves only the chosen matching title", async () => {
  process.env.TMDB_READ_ACCESS_TOKEN = "test-token";
  const candidates = [
    {
      tmdbId: 1,
      title: "Mr. K",
      releaseYear: 2025,
      mediaType: "MOVIE",
      posterUrl: null,
    },
    {
      tmdbId: 2,
      title: "Mr. K",
      releaseYear: 1994,
      mediaType: "MOVIE",
      posterUrl: null,
    },
  ];
  const state = setup({
    parse: async () => ({
      category: "MOVIE",
      items: [],
      rejected: [],
      ambiguous: [{ title: "Mr. K", candidates }],
    }),
  });
  assert.equal((await state.handler(post())).status, 200);
  assert.deepEqual(state.saved[0].p_movies, []);
  assert.equal(state.saved[0].p_status, "PROCESSED");
  assert.equal(state.buttons[1].length, 2);
  const callback = {
    update_id: 2,
    callback_query: {
      id: "callback",
      data: state.buttons[1][0].callbackData,
      message: { message_id: 3, chat: { id: -123, type: "group" } },
    },
  };
  const wrongGroup = {
    ...callback,
    callback_query: {
      ...callback.callback_query,
      message: { message_id: 3, chat: { id: -999, type: "group" } },
    },
  };
  assert.equal((await state.handler(post(wrongGroup))).status, 200);
  assert.equal(state.selections.length, 0);
  const invalid = {
    ...callback,
    callback_query: {
      ...callback.callback_query,
      data: callback.callback_query.data.replace(/:\d+$/, ":999"),
    },
  };
  assert.equal((await state.handler(post(invalid))).status, 200);
  assert.equal(state.selections.length, 0);
  assert.match(state.answers[0], /Invalid movie choice/);
  assert.equal((await state.handler(post(callback))).status, 200);
  assert.equal(state.selections[0].p_movie.tmdbId, 1);
  assert.equal(state.selections[0].p_movie.releaseYear, 2025);
  assert.match(state.answers[1], /Added to the shelf/);
  assert.equal((await state.handler(post(callback))).status, 200);
  assert.equal(state.selections.length, 1);
  assert.match(state.answers[2], /already been handled/);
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
  assert.deepEqual(saved[0].p_movies, []);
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
