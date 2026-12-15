import assert from "node:assert/strict";
import test from "node:test";
import {
  findNetflixTitleUrl,
  netflixSearchUrl,
} from "../src/lib/netflix-link.ts";

const signal = new AbortController().signal;
const response = (...ids) =>
  Response.json({
    results: {
      bindings: ids.map((id) => ({ netflix: { value: id } })),
    },
  });

test("resolves exact movie and series IDs using their respective TMDB properties", async () => {
  for (const [type, property] of [
    ["movie", "P4947"],
    ["tv", "P4983"],
  ]) {
    const url = await findNetflixTitleUrl(
      `https://www.themoviedb.org/${type}/123`,
      signal,
      async (input, options) => {
        assert.equal(input.origin, "https://query.wikidata.org");
        assert.match(
          input.searchParams.get("query"),
          new RegExp(`wdt:${property} "123"`),
        );
        assert.equal(options.signal, signal);
        return response("80057281", "80057281");
      },
    );
    assert.equal(url, "https://www.netflix.com/title/80057281");
  }
});

test("uses no exact link for missing or ambiguous matches", async () => {
  for (const ids of [[], ["80057281", "70178217"]]) {
    assert.equal(
      await findNetflixTitleUrl(
        "https://www.themoviedb.org/tv/123",
        signal,
        async () => response(...ids),
      ),
      null,
    );
  }
  const search = new URL(netflixSearchUrl("Title & More"));
  assert.equal(search.origin, "https://www.netflix.com");
  assert.equal(search.searchParams.get("q"), "Title & More");
});

test("rejects malformed inputs and failed or invalid lookup responses", async () => {
  await assert.rejects(
    findNetflixTitleUrl("https://example.com/movie/123", signal),
    /Invalid TMDB/,
  );
  await assert.rejects(
    findNetflixTitleUrl(
      "https://www.themoviedb.org/movie/123",
      signal,
      async () => new Response(null, { status: 503 }),
    ),
    /HTTP 503/,
  );
  await assert.rejects(
    findNetflixTitleUrl(
      "https://www.themoviedb.org/movie/123",
      signal,
      async () => response("not-an-id"),
    ),
  );
});
