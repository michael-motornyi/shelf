import assert from "node:assert/strict";
import test from "node:test";
import { ensureCatalogEntry } from "../src/app/tv/tv-catalog.ts";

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
