import assert from "node:assert/strict";
import test from "node:test";
import {
  catalogDetails,
  ensureCatalogEntry,
  sortTvMovies,
} from "../src/app/tv/tv-catalog.ts";

test("adding a movie preserves completed availability checks for existing titles", () => {
  const existing = {
    genreStatus: "ready",
    genres: ["Drama"],
    netflix: { status: "not_found" },
    filmix: { status: "available" },
    uaflix: { status: "not_found" },
  };
  const before = { old: existing };
  const after = ensureCatalogEntry(before, "new");

  assert.equal(after.old, existing);
  assert.equal(after.new.filmix.status, "loading");
  assert.equal(ensureCatalogEntry(after, "old"), after);
});

test("keeps TMDB ratings, including zero, and leaves unrated titles without a rating", () => {
  for (const rating of [8.2, 0, null]) {
    const result = catalogDetails({
      genres: ["Drama"],
      rating,
      netflixAvailable: true,
    });
    assert.equal(result.rating, rating);
    assert.deepEqual(result.genres, ["Drama"]);
    assert.equal(result.netflix.status, "available");
  }
  assert.equal(catalogDetails(null).rating, null);
});

test("sorts filtered titles by rating, name, year, or their original newest-first order", () => {
  const movies = [
    { id: "z", title: "Zulu", releaseYear: null },
    { id: "b", title: "Bravo", releaseYear: 2020 },
    { id: "a", title: "alpha", releaseYear: 2024 },
    { id: "c", title: "Charlie", releaseYear: 2024 },
    { id: "d", title: "Delta", releaseYear: 1990 },
  ];
  const catalog = {
    z: { rating: null },
    b: { rating: 0 },
    a: { rating: 8.2 },
    c: { rating: 8.2 },
  };
  const ids = (sort) =>
    sortTvMovies(movies, catalog, sort).map((movie) => movie.id);

  assert.deepEqual(ids("recent"), ["z", "b", "a", "c", "d"]);
  assert.deepEqual(ids("name"), ["a", "b", "c", "d", "z"]);
  assert.deepEqual(ids("year"), ["a", "c", "b", "d", "z"]);
  assert.deepEqual(ids("rating"), ["a", "c", "b", "z", "d"]);
  assert.deepEqual(
    movies.map((movie) => movie.id),
    ["z", "b", "a", "c", "d"],
  );

  catalog.z.rating = 9;
  assert.deepEqual(ids("rating"), ["z", "a", "c", "b", "d"]);
});
