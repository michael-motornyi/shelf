import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { matchesExistingMovie } from "../src/lib/movie-import.ts";
import { parseScreenshot } from "../src/lib/parsers/registry.ts";

const originalFetch = globalThis.fetch;
const originalKey = process.env.VISION_API_KEY;
const originalTmdbToken = process.env.TMDB_READ_ACCESS_TOKEN;
afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalKey === undefined) delete process.env.VISION_API_KEY;
  else process.env.VISION_API_KEY = originalKey;
  if (originalTmdbToken === undefined)
    delete process.env.TMDB_READ_ACCESS_TOKEN;
  else process.env.TMDB_READ_ACCESS_TOKEN = originalTmdbToken;
});

function visionResponse(content) {
  return Response.json({
    choices: [
      { finish_reason: "stop", message: { content: JSON.stringify(content) } },
    ],
  });
}

test("extracts every movie and show as a separate English-titled item", async () => {
  process.env.VISION_API_KEY = "test";
  process.env.TMDB_READ_ACCESS_TOKEN = "test-token";
  const items = [
    { title: "The Innocent", releaseYear: 2021, mediaType: "TV_SHOW" },
    { title: "God's Crooked Lines", releaseYear: 2022, mediaType: "MOVIE" },
    { title: "Another Film", releaseYear: null, mediaType: "MOVIE" },
  ];
  globalThis.fetch = async (input, init) => {
    const url = new URL(input);
    if (url.hostname === "api.themoviedb.org") {
      if (url.pathname.includes("/search/")) {
        const index = items.findIndex(
          (item) => item.title === url.searchParams.get("query"),
        );
        const item = items[index];
        return Response.json({
          results: [
            {
              id: index + 1,
              title: item.title,
              name: item.title,
              release_date: item.releaseYear ? `${item.releaseYear}-01-01` : "",
              first_air_date: item.releaseYear
                ? `${item.releaseYear}-01-01`
                : "",
            },
          ],
        });
      }
      const id = Number(url.pathname.split("/")[3]);
      const item = items[id - 1];
      if (url.pathname.endsWith("/translations")) {
        return Response.json({
          id,
          translations: [
            {
              iso_639_1: "en",
              iso_3166_1: "US",
              data: { title: item.title, name: item.title },
            },
          ],
        });
      }
      if (url.pathname.endsWith("/alternative_titles")) {
        return Response.json({ id, titles: [], results: [] });
      }
      return Response.json({
        id,
        title: item.title,
        name: item.title,
        original_language: "en",
      });
    }
    const request = JSON.parse(init.body);
    return visionResponse(
      request.response_format.json_schema.name === "screenshot_classification"
        ? { category: "MOVIE", confidence: 1 }
        : { items },
    );
  };
  const parsed = await parseScreenshot("data:image/png;base64,AA==");
  assert.equal(parsed.category, "MOVIE");
  assert.deepEqual(parsed.rejected, []);
  assert.deepEqual(
    parsed.items.map(({ title, releaseYear, mediaType }) => ({
      title,
      releaseYear,
      mediaType,
    })),
    items,
  );
});

test("rejects an empty recognized movie list", async () => {
  process.env.VISION_API_KEY = "test";
  globalThis.fetch = async (_url, init) => {
    const request = JSON.parse(init.body);
    return visionResponse(
      request.response_format.json_schema.name === "screenshot_classification"
        ? { category: "MOVIE", confidence: 1 }
        : { items: [] },
    );
  };
  await assert.rejects(
    parseScreenshot("data:image/png;base64,AA=="),
    /incomplete or invalid/,
  );
});

test("recognizes translated legacy names without conflating different TMDB IDs", () => {
  const movie = { tmdbId: 123, aliases: ["Proxies", "Від чужого імені"] };
  assert.equal(
    matchesExistingMovie(movie, { tmdbId: null, title: "Від чужого імені" }),
    true,
  );
  assert.equal(
    matchesExistingMovie(movie, { tmdbId: null, title: " proxies " }),
    true,
  );
  assert.equal(
    matchesExistingMovie(movie, {
      tmdbId: 123,
      title: "Different translation",
    }),
    true,
  );
  assert.equal(
    matchesExistingMovie(movie, { tmdbId: 456, title: "Proxies" }),
    false,
  );
});

test("keeps one verified movie for translations and reports unmatched titles", async () => {
  process.env.VISION_API_KEY = "test";
  process.env.TMDB_READ_ACCESS_TOKEN = "test-token";
  const extracted = [
    { title: "Proxies", releaseYear: 2026, mediaType: "MOVIE" },
    { title: "Від чужого імені", releaseYear: 2026, mediaType: "MOVIE" },
    { title: "Unknown", releaseYear: 2026, mediaType: "MOVIE" },
  ];
  globalThis.fetch = async (input, init) => {
    const url = new URL(input);
    if (url.hostname !== "api.themoviedb.org") {
      const request = JSON.parse(init.body);
      return visionResponse(
        request.response_format.json_schema.name === "screenshot_classification"
          ? { category: "MOVIE", confidence: 1 }
          : { items: extracted },
      );
    }
    if (url.pathname.includes("/search/")) {
      const title = url.searchParams.get("query");
      return Response.json({
        results:
          title === "Unknown"
            ? []
            : [{ id: 1, title, release_date: "2026-01-01" }],
      });
    }
    if (url.pathname.endsWith("/translations")) {
      return Response.json({
        id: 1,
        translations: [
          { iso_639_1: "en", iso_3166_1: "US", data: { title: "Proxies" } },
        ],
      });
    }
    if (url.pathname.endsWith("/alternative_titles")) {
      return Response.json({ id: 1, titles: [] });
    }
    return Response.json({ id: 1, title: "Proxies", original_language: "en" });
  };
  const parsed = await parseScreenshot("data:image/png;base64,AA==");
  assert.equal(parsed.category, "MOVIE");
  assert.deepEqual(
    parsed.items.map((item) => item.title),
    ["Proxies"],
  );
  assert.deepEqual(parsed.rejected, ["Unknown"]);
});

test("asks for a choice when matching names have different release years", async () => {
  process.env.VISION_API_KEY = "test";
  process.env.TMDB_READ_ACCESS_TOKEN = "test-token";
  globalThis.fetch = async (input, init) => {
    const url = new URL(input);
    if (url.hostname !== "api.themoviedb.org") {
      const request = JSON.parse(init.body);
      return visionResponse(
        request.response_format.json_schema.name === "screenshot_classification"
          ? { category: "MOVIE", confidence: 1 }
          : {
              items: [
                { title: "Mr. K", releaseYear: 2024, mediaType: "MOVIE" },
              ],
            },
      );
    }
    assert.equal(url.searchParams.has("primary_release_year"), false);
    return Response.json({
      results: [
        { id: 1, title: "Mr. K", release_date: "2025-01-16" },
        { id: 2, title: "Mr. K", release_date: "1994-02-07" },
      ],
    });
  };
  const parsed = await parseScreenshot("data:image/png;base64,AA==");
  assert.deepEqual(parsed.items, []);
  assert.deepEqual(parsed.rejected, []);
  assert.deepEqual(
    parsed.ambiguous[0].candidates.map((item) => item.tmdbId),
    [1, 2],
  );
});

test("uses a visible year only to resolve a unique matching title", async () => {
  process.env.VISION_API_KEY = "test";
  process.env.TMDB_READ_ACCESS_TOKEN = "test-token";
  const scenarios = [
    { title: "Дюна", year: 2021, years: [1984, 2021], expected: 2 },
    {
      title: "The Show",
      year: 2018,
      years: [1990, 2018],
      type: "TV_SHOW",
      expected: 2,
    },
    { title: "Dune", year: null, years: [1984, 2021], expected: null },
    { title: "Dune", year: 2021, years: [2021, 2021], expected: null },
    { title: "Dune", year: 2020, years: [1984, 2021], expected: null },
    { title: "Dune", year: 2020, years: [2021], expected: 1 },
    {
      title: "Dune",
      year: 2021,
      years: [1984, 2021],
      expected: "unverified",
    },
  ];

  for (const scenario of scenarios) {
    const type = scenario.type ?? "MOVIE";
    globalThis.fetch = async (input, init) => {
      const url = new URL(input);
      if (url.hostname !== "api.themoviedb.org") {
        const request = JSON.parse(init.body);
        return visionResponse(
          request.response_format.json_schema.name ===
            "screenshot_classification"
            ? { category: "MOVIE", confidence: 1 }
            : {
                items: [
                  {
                    title: scenario.title,
                    releaseYear: scenario.year,
                    mediaType: type,
                  },
                ],
              },
        );
      }
      if (url.pathname.includes("/search/")) {
        return Response.json({
          results: scenario.years.map((year, index) => ({
            id: index + 1,
            title: scenario.title,
            name: scenario.title,
            release_date: `${year}-01-01`,
            first_air_date: `${year}-01-01`,
          })),
        });
      }
      const id = Number(url.pathname.split("/")[3]);
      if (url.pathname.endsWith("/translations")) {
        return Response.json({
          id,
          translations:
            scenario.expected === "unverified"
              ? []
              : [
                  {
                    iso_639_1: "en",
                    iso_3166_1: "US",
                    data: { title: "English title", name: "English title" },
                  },
                ],
        });
      }
      if (url.pathname.endsWith("/alternative_titles")) {
        return Response.json({ id, titles: [], results: [] });
      }
      return Response.json({
        id,
        title: scenario.title,
        name: scenario.title,
        original_language: "uk",
      });
    };

    const parsed = await parseScreenshot("data:image/png;base64,AA==");
    if (typeof scenario.expected === "number") {
      assert.deepEqual(
        parsed.items.map((item) => item.tmdbId),
        [scenario.expected],
      );
      assert.deepEqual(parsed.ambiguous, []);
      assert.deepEqual(parsed.rejected, []);
    } else if (scenario.expected === "unverified") {
      assert.deepEqual(parsed.items, []);
      assert.deepEqual(parsed.ambiguous, []);
      assert.deepEqual(parsed.rejected, [scenario.title]);
    } else {
      assert.deepEqual(parsed.items, []);
      assert.deepEqual(
        parsed.ambiguous[0].candidates.map((item) => item.tmdbId),
        scenario.years.map((_, index) => index + 1),
      );
      assert.deepEqual(parsed.rejected, []);
    }
  }
});
