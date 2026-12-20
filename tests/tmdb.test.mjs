import assert from "node:assert/strict";
import test from "node:test";
import {
  findTmdbCandidates,
  findTmdbDetails,
  findTmdbImages,
  findTmdbPoster,
  getTmdbTitle,
  resolveTmdbEnglishTitle,
  searchTmdbTitles,
} from "../src/lib/tmdb.ts";

const movie = {
  title: "Dune",
  releaseYear: 2021,
  mediaType: "MOVIE",
};

function mockSearch(results, check) {
  return async (url, options) => {
    check?.(url, options);
    return Response.json({ results });
  };
}

test("matches the title regardless of year and requests movies with bearer authentication", async () => {
  const poster = await findTmdbPoster(
    movie,
    "test-token",
    mockSearch(
      [{ title: "Dune", release_date: "2025-09-15", poster_path: "/new.jpg" }],
      (url, options) => {
        assert.equal(url.pathname, "/3/search/movie");
        assert.equal(url.searchParams.has("primary_release_year"), false);
        assert.equal(options.headers.Authorization, "Bearer test-token");
      },
    ),
  );
  assert.equal(poster, "https://image.tmdb.org/t/p/w500/new.jpg");
});

test("uses TV search and matches original titles without a year", async () => {
  const poster = await findTmdbPoster(
    { title: "Le Bureau", releaseYear: null, mediaType: "TV_SHOW" },
    "test-token",
    mockSearch(
      [
        {
          name: "The Bureau",
          original_name: "Le Bureau",
          poster_path: "/tv.jpg",
        },
      ],
      (url) => {
        assert.equal(url.pathname, "/3/search/tv");
        assert.equal(url.searchParams.has("first_air_date_year"), false);
      },
    ),
  );
  assert.equal(poster, "https://image.tmdb.org/t/p/w500/tv.jpg");
});

test("matches Ukrainian and Russian screenshot titles using TMDB translations", async () => {
  for (const { title, mediaType, language } of [
    { title: "Дюна", mediaType: "MOVIE", language: "uk-UA" },
    { title: "Игра престолов", mediaType: "TV_SHOW", language: "ru-RU" },
  ]) {
    const calls = [];
    const identity = { title, mediaType, releaseYear: 2021 };
    const request = async (url) => {
      if (String(url).includes("append_to_response")) {
        return Response.json(detailsResponse);
      }
      calls.push(url.searchParams.get("language"));
      assert.equal(url.searchParams.get("query"), title);
      assert.equal(
        url.pathname,
        `/3/search/${mediaType === "MOVIE" ? "movie" : "tv"}`,
      );
      return Response.json({
        results: [
          {
            id: 123,
            title:
              url.searchParams.get("language") === language ? title : "Dune",
            name:
              url.searchParams.get("language") === language ? title : "Dune",
            release_date: "2021-09-15",
            first_air_date: "2021-09-15",
            poster_path: url.searchParams.has("language") ? null : "/cover.jpg",
          },
        ],
      });
    };
    const details = await findTmdbDetails(identity, "test-token", request);
    assert.equal(
      details.posterUrl,
      "https://image.tmdb.org/t/p/w500/cover.jpg",
    );
    assert.equal(details.synopsis, "A story from the provider.");
    assert.deepEqual(calls, [null, "uk-UA", "ru-RU"]);
  }
});

test("resolves a localized screenshot title to a verified English title and aliases", async () => {
  const identity = {
    title: "Від чужого імені",
    releaseYear: 2024,
    mediaType: "MOVIE",
  };
  const result = await resolveTmdbEnglishTitle(
    identity,
    "test-token",
    async (input) => {
      const url = new URL(input);
      if (url.pathname.includes("/search/")) {
        assert.equal(url.searchParams.has("primary_release_year"), false);
        return Response.json({
          results: [
            {
              id: 123,
              title:
                url.searchParams.get("language") === "uk-UA"
                  ? identity.title
                  : "Proxies",
              original_title: "Proxies",
              release_date: "2026-01-01",
            },
          ],
        });
      }
      if (url.pathname.endsWith("/translations")) {
        return Response.json({
          id: 123,
          translations: [
            { iso_639_1: "en", iso_3166_1: "US", data: { title: "Proxies" } },
            {
              iso_639_1: "uk",
              iso_3166_1: "UA",
              data: { title: identity.title },
            },
          ],
        });
      }
      if (url.pathname.endsWith("/alternative_titles")) {
        return Response.json({ id: 123, titles: [{ title: "Another alias" }] });
      }
      return Response.json({
        id: 123,
        title: "Proxies",
        original_title: "Proxies",
        original_language: "en",
      });
    },
  );
  assert.equal(result.title, "Proxies");
  assert.equal(result.tmdbId, 123);
  assert.ok(result.aliases.includes(identity.title));
  assert.ok(result.aliases.includes("Another alias"));
});

test("rejects titles without a verified English translation", async () => {
  const identity = {
    title: "Невідомий фільм",
    releaseYear: null,
    mediaType: "MOVIE",
  };
  assert.equal(
    await resolveTmdbEnglishTitle(identity, "test-token", async (input) => {
      const url = new URL(input);
      if (url.pathname.includes("/search/")) {
        return Response.json({ results: [{ id: 1, title: identity.title }] });
      }
      if (url.pathname.endsWith("/translations")) {
        return Response.json({
          id: 1,
          translations: [
            {
              iso_639_1: "uk",
              iso_3166_1: "UA",
              data: { title: identity.title },
            },
          ],
        });
      }
      if (url.pathname.endsWith("/alternative_titles")) {
        return Response.json({ id: 1, titles: [] });
      }
      return Response.json({
        id: 1,
        title: identity.title,
        original_language: "uk",
      });
    }),
    null,
  );
});

test("does not use popularity to guess a verified English identity", async () => {
  const matches = [
    { id: 1, title: "Dune", release_date: "2021-01-01", popularity: 200 },
    { id: 2, title: "Dune", release_date: "2021-01-02", popularity: 1 },
  ];
  assert.equal(
    await resolveTmdbEnglishTitle(movie, "test-token", mockSearch(matches)),
    null,
  );
});

test("deduplicates translated matches but refuses different ambiguous titles", async () => {
  const identity = { title: "Дюна", releaseYear: null, mediaType: "MOVIE" };
  const result = (id) => ({
    id,
    title: "Дюна",
    release_date: "2021-09-15",
    poster_path: "/cover.jpg",
  });

  assert.equal(
    await findTmdbPoster(identity, "test-token", mockSearch([result(123)])),
    "https://image.tmdb.org/t/p/w500/cover.jpg",
  );
  assert.equal(
    await findTmdbPoster(
      identity,
      "test-token",
      mockSearch([result(123), result(456)]),
    ),
    null,
  );
  await assert.rejects(
    findTmdbPoster(identity, "test-token", async (url) =>
      url.searchParams.get("language") === "ru-RU"
        ? new Response(null, { status: 503 })
        : Response.json({ results: [result(123)] }),
    ),
    /HTTP 503/,
  );
});

test("includes alternative-title matches alongside direct localized matches", async () => {
  const identity = { title: "Тест", releaseYear: 2024, mediaType: "MOVIE" };
  const candidates = await findTmdbCandidates(
    identity,
    "test-token",
    async (input) => {
      const url = new URL(input);
      if (url.pathname.endsWith("/alternative_titles")) {
        return Response.json({ id: 2, titles: [{ title: "Тест" }] });
      }
      return Response.json({
        results: [
          { id: 1, title: "Тест", release_date: "2025-01-01" },
          { id: 2, title: "Other", release_date: "1990-01-01" },
        ],
      });
    },
  );
  assert.deepEqual(
    candidates.map((candidate) => candidate.tmdbId),
    [1, 2],
  );
});

test("matches the screenshot's Ukrainian alternative title to the movie's poster and details", async () => {
  const identity = {
    title: "Джулі і Джулія",
    releaseYear: 2009,
    mediaType: "MOVIE",
  };
  const calls = [];
  const request = async (url, options) => {
    calls.push(String(url));
    assert.equal(options.headers.Authorization, "Bearer test-token");
    if (String(url).endsWith("/alternative_titles")) {
      const id = Number(String(url).split("/").at(-2));
      return Response.json({
        id,
        titles:
          id === 24803 ? [{ title: "Джулі і Джулія", iso_3166_1: "UA" }] : [],
      });
    }
    if (String(url).includes("append_to_response")) {
      return Response.json({ ...detailsResponse, id: 24803 });
    }
    return Response.json({
      results: [
        {
          id: 24803,
          title:
            url.searchParams.get("language") === "uk-UA"
              ? "Джулі та Джулія"
              : "Julie & Julia",
          original_title: "Julie & Julia",
          release_date: "2009-08-07",
          poster_path: "/julie.jpg",
        },
        {
          id: 58084,
          title: "Джулія і Джулія",
          release_date: "1988-02-05",
          poster_path: "/different.jpg",
        },
      ],
    });
  };
  const details = await findTmdbDetails(identity, "test-token", request);
  assert.equal(details.posterUrl, "https://image.tmdb.org/t/p/w500/julie.jpg");
  assert.equal(details.synopsis, "A story from the provider.");
  assert.deepEqual(
    calls.filter((url) => url.endsWith("/alternative_titles")),
    [
      "https://api.themoviedb.org/3/movie/24803/alternative_titles",
      "https://api.themoviedb.org/3/movie/58084/alternative_titles",
    ],
  );
});

test("checks TV alternative titles without guessing between ambiguous matches", async () => {
  const identity = {
    title: "Русское название",
    releaseYear: null,
    mediaType: "TV_SHOW",
  };
  const show = (id) => ({
    id,
    name: `Show ${id}`,
    first_air_date: "2020-01-01",
    poster_path: `/show${id}.jpg`,
  });
  const request = (ambiguous) => async (url) => {
    if (String(url).endsWith("/alternative_titles")) {
      const id = Number(String(url).split("/").at(-2));
      return Response.json({
        id,
        results: [
          { title: id === 1 || ambiguous ? identity.title : "Another title" },
        ],
      });
    }
    return Response.json({ results: [show(1), show(2)] });
  };
  assert.equal(
    await findTmdbPoster(identity, "test-token", request(false)),
    "https://image.tmdb.org/t/p/w500/show1.jpg",
  );
  assert.equal(
    await findTmdbPoster(identity, "test-token", request(true)),
    null,
  );
});

test("reports invalid or failed alternative-title responses", async () => {
  const identity = {
    title: "Джулі і Джулія",
    releaseYear: 2009,
    mediaType: "MOVIE",
  };
  for (const alternateResponse of [
    () => new Response(null, { status: 503 }),
    () => Response.json({ id: 2, titles: [] }),
    () => Response.json({ id: 1 }),
  ]) {
    await assert.rejects(
      findTmdbPoster(identity, "test-token", async (url) =>
        String(url).endsWith("/alternative_titles")
          ? alternateResponse()
          : Response.json({
              results: [
                { id: 1, title: "Julie & Julia", release_date: "2009-08-07" },
              ],
            }),
      ),
    );
  }
});

test("does not guess between ambiguous titles or use unrelated posters", async () => {
  const matches = [
    { title: "Dune", release_date: "1984-12-14", poster_path: "/old.jpg" },
    { title: "Dune", release_date: "2021-09-15", poster_path: "/new.jpg" },
    {
      title: "Dune Messiah",
      release_date: "2021-09-15",
      poster_path: "/other.jpg",
    },
  ];
  assert.equal(
    await findTmdbPoster(
      { ...movie, releaseYear: null },
      "test-token",
      mockSearch(matches),
    ),
    null,
  );
  assert.equal(
    await findTmdbPoster(movie, "test-token", mockSearch([matches[2]])),
    null,
  );
  assert.equal(
    await findTmdbPoster(
      movie,
      "test-token",
      mockSearch([
        { title: "Dune", release_date: "2021-09-15", poster_path: null },
      ]),
    ),
    null,
  );
});

test("does not use popularity to choose between same-name movies", async () => {
  const matches = [
    {
      title: "Dune",
      release_date: "2021-09-10",
      poster_path: "/minor.jpg",
      popularity: 3,
    },
    {
      title: "Dune",
      release_date: "2021-09-15",
      poster_path: "/major.jpg",
      popularity: 200,
    },
    {
      title: "Dune Messiah",
      release_date: "2021-09-15",
      poster_path: "/other.jpg",
      popularity: 1000,
    },
  ];
  assert.equal(
    await findTmdbPoster(movie, "test-token", mockSearch(matches)),
    null,
  );
  assert.equal(
    await findTmdbPoster(
      { ...movie, releaseYear: null },
      "test-token",
      mockSearch(matches),
    ),
    null,
  );
});

test("leaves same-year matches ambiguous without a clear popularity lead", async () => {
  const matches = [
    {
      title: "Dune",
      release_date: "2021-09-10",
      poster_path: "/first.jpg",
      popularity: 20,
    },
    {
      title: "Dune",
      release_date: "2021-09-15",
      poster_path: "/second.jpg",
      popularity: 10,
    },
  ];
  assert.equal(
    await findTmdbPoster(movie, "test-token", mockSearch(matches)),
    null,
  );
  assert.equal(
    await findTmdbPoster(
      movie,
      "test-token",
      mockSearch([matches[0], { ...matches[1], popularity: undefined }]),
    ),
    null,
  );
});

test("reports provider errors and rejects unsafe poster paths", async () => {
  await assert.rejects(
    findTmdbPoster(
      movie,
      "test-token",
      async () => new Response(null, { status: 401 }),
    ),
    /HTTP 401/,
  );
  await assert.rejects(
    findTmdbPoster(
      movie,
      "test-token",
      mockSearch([
        {
          title: "Dune",
          release_date: "2021-09-15",
          poster_path: "/../bad.jpg",
        },
      ]),
    ),
    /invalid poster path/,
  );
});

test("loads deduplicated backdrops and posters for matching movies and TV shows", async () => {
  for (const mediaType of ["MOVIE", "TV_SHOW"]) {
    const calls = [];
    const images = await findTmdbImages(
      { ...movie, mediaType },
      "test-token",
      async (url, options) => {
        calls.push(String(url));
        assert.equal(options.headers.Authorization, "Bearer test-token");
        if (calls.length === 1) {
          return Response.json({
            results: [
              {
                id: 123,
                title: "Dune",
                name: "Dune",
                release_date: "2021-09-15",
                first_air_date: "2021-09-15",
                poster_path: null,
              },
            ],
          });
        }
        return Response.json({
          backdrops: [{ file_path: "/scene.jpg" }],
          posters: [{ file_path: "/poster.jpg" }, { file_path: "/scene.jpg" }],
        });
      },
    );
    assert.equal(
      calls[1],
      `https://api.themoviedb.org/3/${mediaType === "MOVIE" ? "movie" : "tv"}/123/images`,
    );
    assert.deepEqual(images, [
      "https://image.tmdb.org/t/p/original/scene.jpg",
      "https://image.tmdb.org/t/p/original/poster.jpg",
    ]);
  }
});

test("returns an empty gallery for unmatched titles and reports image API errors", async () => {
  assert.deepEqual(
    await findTmdbImages(movie, "test-token", mockSearch([])),
    [],
  );
  await assert.rejects(
    findTmdbImages(movie, "test-token", async (url) => {
      if (String(url).endsWith("/images"))
        return new Response(null, { status: 503 });
      return Response.json({
        results: [
          {
            id: 123,
            title: "Dune",
            release_date: "2021-09-15",
            poster_path: null,
          },
        ],
      });
    }),
    /HTTP 503/,
  );
});

const detailsResponse = {
  id: 123,
  title: "Dune",
  name: "Dune",
  overview: "A story from the provider.",
  tagline: "An epic.",
  release_date: "2021-09-15",
  first_air_date: "2021-09-15",
  runtime: 155,
  status: "Released",
  original_language: "en",
  genres: [{ name: "Adventure" }],
  production_countries: [{ name: "Canada" }],
  vote_average: 8.2,
  vote_count: 100,
  "watch/providers": { results: {} },
  credits: {
    cast: [
      { id: 10, name: "Actor", character: "Paul", profile_path: "/actor.jpg" },
    ],
    crew: [
      { name: "Director", job: "Director" },
      { name: "Writer", job: "Writer" },
    ],
  },
};

function mockDetails(details, check) {
  return async (url, options) => {
    check?.(url, options);
    if (String(url).includes("/search/")) {
      return Response.json({
        results: [
          {
            id: 123,
            title: "Dune",
            name: "Dune",
            release_date: "2021-09-15",
            first_air_date: "2021-09-15",
            poster_path: "/cover.jpg",
          },
        ],
      });
    }
    return Response.json(details);
  };
}

test("loads fresh provider details and credits without relying on stored metadata", async () => {
  const calls = [];
  const details = await findTmdbDetails(
    movie,
    "test-token",
    mockDetails(detailsResponse, (url, options) => {
      calls.push(String(url));
      assert.equal(options.cache, "no-store");
      assert.equal(options.headers.Authorization, "Bearer test-token");
    }),
  );
  assert.equal(
    calls[1],
    "https://api.themoviedb.org/3/movie/123?append_to_response=credits,watch/providers,videos",
  );
  assert.equal(details.title, "Dune");
  assert.equal(details.posterUrl, "https://image.tmdb.org/t/p/w500/cover.jpg");
  assert.equal(details.synopsis, "A story from the provider.");
  assert.deepEqual(details.cast, [
    {
      id: 10,
      name: "Actor",
      character: "Paul",
      photoUrl: "https://image.tmdb.org/t/p/w500/actor.jpg",
    },
  ]);
  assert.deepEqual(details.directors, ["Director"]);
  assert.equal(details.rating, 8.2);
  assert.equal(details.runtime, 155);
  assert.deepEqual(details.genres, ["Adventure"]);
  assert.equal(details.trailerKey, null);
});

test("selects an official YouTube trailer and rejects unsafe video keys", async () => {
  const details = await findTmdbDetails(
    movie,
    "test-token",
    mockDetails(
      {
        ...detailsResponse,
        videos: {
          results: [
            {
              key: "abcdefghijk",
              site: "YouTube",
              type: "Trailer",
              official: false,
            },
            {
              key: "https://evil",
              site: "YouTube",
              type: "Trailer",
              official: true,
            },
            {
              key: "ABCDEFGHIJK",
              site: "YouTube",
              type: "Trailer",
              official: true,
            },
            {
              key: "LMNOPQRSTUV",
              site: "Vimeo",
              type: "Trailer",
              official: true,
            },
          ],
        },
      },
      (url) => {
        if (!String(url).includes("/search/")) {
          assert.equal(
            String(url),
            "https://api.themoviedb.org/3/movie/123?append_to_response=credits,watch/providers,videos",
          );
        }
      },
    ),
  );
  assert.equal(details.trailerKey, "ABCDEFGHIJK");
});

test("maps TV creators and seasons and does not present an unrated show as rated zero", async () => {
  const details = await findTmdbDetails(
    { ...movie, mediaType: "TV_SHOW" },
    "test-token",
    mockDetails(
      {
        ...detailsResponse,
        title: undefined,
        overview: null,
        tagline: null,
        runtime: undefined,
        episode_run_time: [45],
        number_of_seasons: 2,
        number_of_episodes: 16,
        created_by: [{ name: "Creator" }],
        vote_count: 0,
        vote_average: 0,
      },
      (url) => {
        if (!String(url).includes("/search/")) {
          assert.equal(
            String(url),
            "https://api.themoviedb.org/3/tv/123?append_to_response=credits,watch/providers,videos",
          );
        }
      },
    ),
  );
  assert.equal(details.rating, null);
  assert.equal(details.runtime, 45);
  assert.equal(details.seasons, 2);
  assert.equal(details.episodes, 16);
  assert.equal(details.synopsis, null);
  assert.deepEqual(details.creators, ["Creator"]);
});

test("checks Netflix subscription availability in Ukraine for movies and series", async () => {
  const cases = [
    { results: { UA: { flatrate: [{ provider_id: 8 }] } }, available: true },
    { results: { UA: { flatrate: [{ provider_id: 119 }] } }, available: false },
    { results: { US: { flatrate: [{ provider_id: 8 }] } }, available: false },
    { results: { UA: { buy: [{ provider_id: 8 }] } }, available: false },
    { results: {}, available: false },
  ];
  for (const mediaType of ["MOVIE", "TV_SHOW"]) {
    for (const { results, available } of cases) {
      const details = await findTmdbDetails(
        { ...movie, mediaType },
        "test-token",
        mockDetails({
          ...detailsResponse,
          "watch/providers": { results },
        }),
      );
      assert.equal(details.netflixAvailable, available);
    }
  }
});

test("reports missing or failed watch-provider responses instead of claiming no Netflix listing", async () => {
  for (const providers of [undefined, { success: false }, { results: null }]) {
    await assert.rejects(
      findTmdbDetails(
        movie,
        "test-token",
        mockDetails({ ...detailsResponse, "watch/providers": providers }),
      ),
    );
  }
});

test("handles missing cast photos and rejects unsafe profile paths", async () => {
  const castDetails = (cast) => ({
    ...detailsResponse,
    credits: { ...detailsResponse.credits, cast },
  });
  const person = { id: 10, name: "Actor", character: "Paul" };
  const details = await findTmdbDetails(
    movie,
    "test-token",
    mockDetails(
      castDetails([person, { ...person, id: 11, profile_path: null }]),
    ),
  );
  assert.deepEqual(
    details.cast.map((actor) => actor.photoUrl),
    [null, null],
  );
  await assert.rejects(
    findTmdbDetails(
      movie,
      "test-token",
      mockDetails(castDetails([{ ...person, profile_path: "/../actor.jpg" }])),
    ),
    /invalid.*image path/,
  );
});

test("does not invent details for unmatched titles or provider failures", async () => {
  assert.equal(
    await findTmdbDetails(movie, "test-token", mockSearch([])),
    null,
  );
  await assert.rejects(
    findTmdbDetails(movie, "test-token", async (url) => {
      if (String(url).includes("/search/")) {
        return Response.json({
          results: [
            {
              id: 123,
              title: "Dune",
              release_date: "2021-09-15",
              poster_path: null,
            },
          ],
        });
      }
      return new Response(null, { status: 503 });
    }),
    /HTTP 503/,
  );
});

test("name search returns selectable movie and series identities but not people", async () => {
  const results = await searchTmdbTitles(
    "Dune",
    "test-token",
    async (url, options) => {
      assert.equal(url.pathname, "/3/search/multi");
      assert.equal(url.searchParams.get("query"), "Dune");
      assert.equal(url.searchParams.get("include_adult"), "false");
      assert.equal(options.headers.Authorization, "Bearer test-token");
      return Response.json({
        results: [
          {
            id: 1,
            media_type: "movie",
            title: "Dune",
            release_date: "2021-09-15",
            poster_path: "/cover.jpg",
          },
          {
            id: 2,
            media_type: "tv",
            name: "Dune",
            first_air_date: "",
            poster_path: null,
          },
          { id: 3, media_type: "person", name: "An actor" },
        ],
      });
    },
  );
  assert.deepEqual(results, [
    {
      tmdbId: 1,
      title: "Dune",
      releaseYear: 2021,
      mediaType: "MOVIE",
      posterUrl: "https://image.tmdb.org/t/p/w500/cover.jpg",
    },
    {
      tmdbId: 2,
      title: "Dune",
      releaseYear: null,
      mediaType: "TV_SHOW",
      posterUrl: null,
    },
  ]);
});

test("saved TMDB selections resolve by exact ID rather than title matching", async () => {
  for (const mediaType of ["MOVIE", "TV_SHOW"]) {
    const request = async (url) => {
      assert.equal(
        String(url),
        `https://api.themoviedb.org/3/${mediaType === "MOVIE" ? "movie" : "tv"}/123`,
      );
      return Response.json({
        id: 123,
        title: "Dune",
        name: "Dune",
        release_date: "2021-09-15",
        first_air_date: "2000-12-03",
        poster_path: "/cover.jpg",
      });
    };
    const identity = await getTmdbTitle(123, mediaType, "test-token", request);
    assert.equal(identity.releaseYear, mediaType === "MOVIE" ? 2021 : 2000);
    assert.equal(identity.mediaType, mediaType);
    assert.equal(
      await findTmdbPoster(
        { ...movie, title: "Old title", tmdbId: 123, mediaType },
        "test-token",
        request,
      ),
      identity.posterUrl,
    );
  }
});

test("name lookup rejects invalid selections, unsafe covers and provider failures", async () => {
  await assert.rejects(
    getTmdbTitle(123, "MOVIE", "test-token", async () =>
      Response.json({ id: 456, title: "Different movie" }),
    ),
    /different title/,
  );
  await assert.rejects(
    searchTmdbTitles(
      "Dune",
      "test-token",
      async () => new Response(null, { status: 503 }),
    ),
    /HTTP 503/,
  );
  await assert.rejects(
    searchTmdbTitles("Dune", "test-token", async () =>
      Response.json({
        results: [
          {
            id: 123,
            media_type: "movie",
            title: "Dune",
            poster_path: "/../unsafe.jpg",
          },
        ],
      }),
    ),
    /invalid.*image path/,
  );
});
