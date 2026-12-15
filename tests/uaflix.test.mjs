import assert from "node:assert/strict";
import test from "node:test";
import { findUaflixTitle } from "../src/lib/uaflix.ts";

const movie = { title: "The Matrix", releaseYear: 1999, mediaType: "MOVIE" };
const item = (id, extra = {}) => ({
  id,
  name: "Матриця / The Matrix",
  name_ua: "Матриця",
  name_original: "The Matrix",
  year: 1999,
  is_series: false,
  has_playback: true,
  is_announcement: false,
  ...extra,
});
const page = (items, next_cursor = null) =>
  Response.json({ items, next_cursor });

test("UAFlix requires exact identity and playable content, not the first search result", async () => {
  const url = await findUaflixTitle(movie, async (url, options) => {
    assert.equal(url.origin, "https://app.uafix.net");
    assert.equal(url.pathname, "/v1/search");
    assert.equal(url.searchParams.get("q"), movie.title);
    assert.equal(options.cache, "no-store");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.Authorization, undefined);
    return page([
      item(1, { is_series: true }),
      item(2, { year: 2003 }),
      item(3, {
        name: "Матриця 2 / The Matrix Reloaded",
        name_ua: "Матриця 2",
        name_original: "The Matrix Reloaded",
      }),
      item(4),
    ]);
  });
  assert.equal(url, "https://app.uafix.net/title/4");
});

test("announcements and absent or unknown playback never receive badges", async () => {
  assert.equal(
    await findUaflixTitle(movie, async () =>
      page([
        item(1, { has_playback: false }),
        item(2, { has_playback: null }),
        item(3, { has_playback: undefined }),
        item(4, { is_announcement: true }),
      ]),
    ),
    null,
  );
  assert.equal(await findUaflixTitle(movie, async () => page([])), null);
});

test("Ukrainian names and series identities match without inventing a movie match", async () => {
  const url = await findUaflixTitle(
    { title: "Матриця - частина 1", releaseYear: 1999, mediaType: "TV_SHOW" },
    async () =>
      page([
        item(1, { name_ua: "Матриця - Частина 1" }),
        item(2, { name_ua: "Матриця - Частина 1", is_series: true }),
      ]),
  );
  assert.equal(url, "https://app.uafix.net/title/2");
});

test("pagination is checked for ambiguous matches and duplicate IDs are deduplicated", async () => {
  for (const secondId of [1, 2]) {
    const calls = [];
    const result = await findUaflixTitle(movie, async (url) => {
      calls.push(url.searchParams.get("cursor"));
      return calls.length === 1
        ? page([item(1)], "next page")
        : page([item(secondId)]);
    });
    assert.deepEqual(calls, [null, "next page"]);
    assert.equal(
      result,
      secondId === 1 ? "https://app.uafix.net/title/1" : null,
    );
  }
  assert.equal(
    await findUaflixTitle({ ...movie, releaseYear: null }, async () =>
      page([item(1), item(2, { year: 2021 })]),
    ),
    null,
  );
});

test("provider failures, unsafe IDs and repeated cursors surface errors rather than false absence", async () => {
  await assert.rejects(
    findUaflixTitle(
      movie,
      async () => new Response("Offline", { status: 503 }),
    ),
    /UAFlix catalog lookup failed \(HTTP 503\)/,
  );
  await assert.rejects(
    findUaflixTitle(movie, async () => new Response("<html>Sign in</html>")),
    SyntaxError,
  );
  for (const data of [
    { error: "Unavailable" },
    { items: [item("javascript:alert(1)")], next_cursor: null },
    { items: [item(1)], next_cursor: 42 },
  ]) {
    await assert.rejects(
      findUaflixTitle(movie, async () => Response.json(data)),
    );
  }
  await assert.rejects(
    findUaflixTitle(movie, async () => page([], "same")),
    /repeated search cursor/,
  );
});
