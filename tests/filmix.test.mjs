import assert from "node:assert/strict";
import test from "node:test";
import { findFilmixTitle } from "../src/lib/filmix.ts";

const movie = { title: "Dune", releaseYear: 2021, mediaType: "MOVIE" };
const listing = (id, year, section = "film", extra = {}) => ({
  id,
  title: "Дюна",
  original_name: "Dune",
  year,
  link: `https://filmix.gg/${section}/drama/${id}-v-dune-${year}.html`,
  ...extra,
});

test("website badges require exact title, year and media type, not the first search result", async () => {
  const url = await findFilmixTitle(movie, [], async (url, options) => {
    assert.equal(url.searchParams.get("search_word"), "Dune");
    assert.equal(options.headers["X-Requested-With"], "XMLHttpRequest");
    assert.equal(options.cache, "no-store");
    assert.equal(options.redirect, "error");
    return Response.json({
      posts: [
        listing(1, 1984),
        listing(2, 2021, "seria"),
        listing(3, 2021, "film", { original_name: "Dune: Part Two" }),
        listing(4, 2021),
      ],
    });
  });
  assert.equal(url, listing(4, 2021).link);
});

test("Android TV API origins are tried in order when website and alternate servers fail", async (t) => {
  const warnings = t.mock.method(console, "warn", () => {});
  const origins = [];
  const url = await findFilmixTitle(
    { title: "Game of Thrones", releaseYear: 2011, mediaType: "TV_SHOW" },
    ["https://first.example", "https://second.example"],
    async (url, options) => {
      origins.push(url.origin);
      if (url.origin !== "https://second.example") {
        return new Response("Offline", { status: 503 });
      }
      assert.equal(url.pathname, "/api/v2/search");
      assert.equal(url.searchParams.get("story"), "Game of Thrones");
      assert.equal(url.searchParams.get("user_dev_token"), "");
      assert.ok(url.searchParams.get("user_dev_id"));
      assert.equal(options.headers.Authorization, undefined);
      return Response.json([
        {
          id: 1,
          title: "Игра престолов",
          original_title: "Game of Thrones",
          year: 2011,
          section: 0,
          alt_name: "wrong-type",
        },
        {
          id: 2,
          title: "Игра престолов",
          original_title: "Game of Thrones",
          year: 2011,
          section: 7,
          alt_name: "game-of-thrones-2011",
          quality: "4K UHD 2160",
        },
        {
          id: 3,
          title: "Other",
          original_title: "Other",
          year: 0,
          section: 0,
          alt_name: "unknown-year",
        },
      ]);
    },
  );
  assert.deepEqual(origins, [
    "https://filmix.gg",
    "https://first.example",
    "https://second.example",
  ]);
  assert.equal(warnings.mock.callCount(), 2);
  assert.equal(url, "https://filmix.gg/2-game-of-thrones-2011.html");
});

test("ambiguous remakes, unrelated titles, and known trailers never receive badges", async () => {
  for (const [identity, posts] of [
    [{ ...movie, releaseYear: null }, [listing(1, 1984), listing(2, 2021)]],
    [movie, [listing(1, 2021), listing(2, 2021)]],
    [movie, [listing(1, 2021, "film", { original_name: "Dune: Part Two" })]],
    [movie, [listing(1, 2021, "film", { quality: "Трейлер" })]],
  ]) {
    assert.equal(
      await findFilmixTitle(identity, [], async () => Response.json({ posts })),
      null,
    );
  }
});

test("a missing website match can be found through the Android guest catalog", async () => {
  const url = await findFilmixTitle(movie, undefined, async (url) =>
    url.hostname === "filmix.gg"
      ? Response.json({ posts: [] })
      : Response.json([
          {
            id: 45,
            title: "Dune",
            year: 2021,
            section: 0,
            alt_name: "dune-2021",
            quality: "WEB-DLRip 1080",
          },
        ]),
  );
  assert.equal(url, "https://filmix.gg/45-dune-2021.html");
});

test("failed, malformed or partially unavailable checks are not reported as absence", async (t) => {
  t.mock.method(console, "warn", () => {});
  for (const response of [
    () => new Response("Offline", { status: 503 }),
    () => Response.json({ message: null }),
    (url) =>
      url.hostname === "filmix.gg"
        ? Response.json({ posts: [] })
        : new Response("Offline", { status: 503 }),
  ]) {
    await assert.rejects(
      findFilmixTitle(movie, undefined, async (url) => response(url)),
      /Filmix availability could not be fully checked/,
    );
  }
});

test("provider links and configured origins cannot inject foreign links or credentials", async (t) => {
  t.mock.method(console, "warn", () => {});
  for (const link of [
    "javascript:alert(1)",
    "https://evil.example/1-dune.html",
    "https://filmix.gg@evil.example/1-dune.html",
    "https://filmix.gg/film/drama/999-v-wrong.html",
  ]) {
    await assert.rejects(
      findFilmixTitle(movie, [], async () =>
        Response.json({ posts: [listing(1, 2021, "film", { link })] }),
      ),
      /Filmix availability could not be fully checked/,
    );
  }
  for (const origin of [
    "https://name:secret@example.com",
    "https://example.com/api/v2",
    "file:///etc",
    "https://example.com?token=secret",
  ]) {
    await assert.rejects(
      findFilmixTitle(movie, [origin], async () => {
        assert.fail("Invalid configuration must not send a request.");
      }),
    );
  }
});
