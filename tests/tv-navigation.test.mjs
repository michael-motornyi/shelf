import assert from "node:assert/strict";
import test from "node:test";
import { tvMovieId, tvMoviePath } from "../src/app/tv/tv-navigation.ts";

test("TV movie URLs round-trip encoded IDs", () => {
  const id = "movie with spaces";
  assert.equal(tvMoviePath(id), "/tv/movie/movie%20with%20spaces");
  assert.equal(tvMovieId(tvMoviePath(id)), id);
  assert.equal(tvMovieId(`${tvMoviePath(id)}/`), id);
});

test("non-movie and malformed paths do not select a title", () => {
  for (const path of [
    "/",
    "/tv",
    "/tv/movie/",
    "/tv/movie/id/extra",
    "/tv/movie/%",
  ]) {
    assert.equal(tvMovieId(path), null);
  }
});
