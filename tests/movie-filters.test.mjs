import assert from "node:assert/strict";
import test from "node:test";
import { matchesMovieFilters } from "../src/lib/movie-filters.ts";

const movie = {
  id: "movie",
  title: "The Odyssey",
  releaseYear: 2026,
  mediaType: "MOVIE",
  watched: false,
};
const filters = {
  search: "",
  watched: "unwatched",
  genres: [],
  mediaType: "",
  availableOnly: false,
  sources: [],
};

test("watched status excludes watched titles until All or Watched is selected", () => {
  assert.equal(matchesMovieFilters(movie, filters), true);
  assert.equal(
    matchesMovieFilters({ ...movie, watched: true }, filters),
    false,
  );
  assert.equal(
    matchesMovieFilters(movie, { ...filters, watched: "watched" }),
    false,
  );
  assert.equal(
    matchesMovieFilters(
      { ...movie, watched: true },
      { ...filters, watched: "watched" },
    ),
    true,
  );
  for (const watched of [true, false]) {
    assert.equal(
      matchesMovieFilters(
        { ...movie, watched },
        { ...filters, watched: "all" },
      ),
      true,
    );
  }
});

test("genre, type and normalized title search must all match", () => {
  const combined = {
    ...filters,
    genres: ["Adventure"],
    mediaType: "MOVIE",
    search: "  odYSSEy ",
  };
  assert.equal(
    matchesMovieFilters(movie, combined, ["Drama", "Adventure"]),
    true,
  );
  for (const change of [
    { genres: ["Comedy"] },
    { mediaType: "TV_SHOW" },
    { search: "something else" },
    { watched: "watched" },
  ]) {
    assert.equal(
      matchesMovieFilters(movie, { ...combined, ...change }, ["Adventure"]),
      false,
    );
  }
  assert.equal(
    matchesMovieFilters(
      { ...movie, mediaType: "TV_SHOW" },
      { ...filters, mediaType: "TV_SHOW" },
    ),
    true,
  );
});

test("unavailable genres only exclude titles when a genre filter is selected", () => {
  assert.equal(
    matchesMovieFilters(movie, { ...filters, genres: ["Adventure"] }),
    false,
  );
  assert.equal(matchesMovieFilters(movie, filters, []), true);
});

test("multiple genres match any selection while other filters still apply", () => {
  const selected = {
    ...filters,
    genres: ["Adventure", "Comedy"],
    mediaType: "MOVIE",
  };
  assert.equal(matchesMovieFilters(movie, selected, ["Comedy"]), true);
  assert.equal(matchesMovieFilters(movie, selected, ["Adventure"]), true);
  assert.equal(matchesMovieFilters(movie, selected, ["Drama"]), false);
  assert.equal(
    matchesMovieFilters(movie, { ...selected, mediaType: "TV_SHOW" }, [
      "Comedy",
    ]),
    false,
  );
});

test("Available requires a confirmed source; All also includes unchecked or unavailable titles", () => {
  const available = { ...filters, availableOnly: true };
  assert.equal(matchesMovieFilters(movie, available), false);
  assert.equal(matchesMovieFilters(movie, available, [], []), false);
  for (const source of ["Netflix", "Filmix", "UAFlix"]) {
    assert.equal(matchesMovieFilters(movie, available, [], [source]), true);
  }
  assert.equal(matchesMovieFilters(movie, filters, [], []), true);
});

test("availability combines with watched status, title, type and selected genres", () => {
  const selected = {
    ...filters,
    availableOnly: true,
    genres: ["Adventure"],
    search: "odyssey",
    mediaType: "MOVIE",
  };
  assert.equal(
    matchesMovieFilters(movie, selected, ["Adventure"], ["Filmix"]),
    true,
  );
  assert.equal(matchesMovieFilters(movie, selected, ["Adventure"], []), false);
  for (const change of [
    { watched: "watched" },
    { search: "different" },
    { mediaType: "TV_SHOW" },
    { genres: ["Comedy"] },
  ]) {
    assert.equal(
      matchesMovieFilters(
        movie,
        { ...selected, ...change },
        ["Adventure"],
        ["Filmix"],
      ),
      false,
    );
  }
});

test("selected sources match any checked source, even with Availability set to All", () => {
  for (const availableOnly of [true, false]) {
    const selected = {
      ...filters,
      availableOnly,
      sources: ["Netflix", "UAFlix"],
    };
    for (const sources of [["Netflix"], ["UAFlix"], ["Filmix", "UAFlix"]]) {
      assert.equal(matchesMovieFilters(movie, selected, [], sources), true);
    }
    for (const sources of [[], ["Filmix"]]) {
      assert.equal(matchesMovieFilters(movie, selected, [], sources), false);
    }
    assert.equal(
      matchesMovieFilters(movie, { ...selected, sources: [] }, [], ["Filmix"]),
      true,
    );
    assert.equal(
      matchesMovieFilters(
        movie,
        { ...selected, genres: ["Drama"] },
        ["Comedy"],
        ["Netflix"],
      ),
      false,
    );
  }
});
