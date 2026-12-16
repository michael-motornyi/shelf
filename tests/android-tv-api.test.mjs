import assert from "node:assert/strict";
import test from "node:test";
import { createTvFetch } from "../android/web/tv-api.ts";

globalThis.location = new URL("https://appassets.androidplatform.net/");

test("TV collection requests use the public Supabase API", async () => {
  const calls = [];
  const fetchTv = createTvFetch(
    async (url, init) => {
      calls.push({ url: new URL(url), init });
      if (new URL(url).pathname.endsWith("/tv_access_ready")) {
        return Response.json(true);
      }
      return Response.json([{ id: "movie1", watched: false }]);
    },
    "https://example.supabase.co",
    "public-key",
  );

  const response = await fetchTv("/api/movies?filter=all");
  assert.deepEqual(await response.json(), {
    movies: [{ id: "movie1", watched: false }],
  });
  assert.equal(calls[1].url.pathname, "/rest/v1/MovieItem");
  assert.equal(calls[1].url.searchParams.get("order"), "createdAt.desc");
  assert.equal(calls[1].init.headers.get("apikey"), "public-key");
  assert.equal(calls[1].init.cache, "no-store");
});

test("missing TV migration reports an error instead of an empty collection", async () => {
  const fetchTv = createTvFetch(
    async () => Response.json({ error: "Function not found" }, { status: 404 }),
    "https://example.supabase.co",
    "public-key",
  );
  const response = await fetchTv("/api/movies");
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /migration/);
});

test("TV watched updates only send watched and report missing rows", async () => {
  const calls = [];
  const fetchTv = createTvFetch(
    async (url, init) => {
      calls.push({ url: new URL(url), init });
      return Response.json([]);
    },
    "https://example.supabase.co",
    "public-key",
  );

  const invalid = await fetchTv("/api/movies/movie1", {
    method: "PATCH",
    body: JSON.stringify({ watched: true, title: "changed" }),
  });
  assert.equal(invalid.status, 400);
  assert.equal(calls.length, 0);

  const missing = await fetchTv("/api/movies/movie1", {
    method: "PATCH",
    body: JSON.stringify({ watched: true }),
  });
  assert.equal(missing.status, 404);
  assert.equal(calls[0].url.searchParams.get("id"), "eq.movie1");
  assert.deepEqual(JSON.parse(calls[0].init.body), { watched: true });
  assert.equal(calls[0].init.headers.get("Prefer"), "return=representation");
});

test("TV deletion targets one movie and reports missing rows and failures", async () => {
  const calls = [];
  let result = Response.json([{ id: "movie1" }]);
  const fetchTv = createTvFetch(
    async (url, init) => {
      calls.push({ url: new URL(url), init });
      return result;
    },
    "https://example.supabase.co",
    "public-key",
  );

  const deleted = await fetchTv("/api/movies/movie1", { method: "DELETE" });
  assert.deepEqual(await deleted.json(), { success: true });
  assert.equal(calls[0].url.searchParams.get("id"), "eq.movie1");
  assert.equal(calls[0].url.searchParams.get("select"), "id");
  assert.equal(calls[0].init.method, "DELETE");
  assert.equal(calls[0].init.headers.get("Prefer"), "return=representation");

  result = Response.json([]);
  const missing = await fetchTv("/api/movies/missing", { method: "DELETE" });
  assert.equal(missing.status, 404);

  result = Response.json({ error: "Denied" }, { status: 403 });
  const denied = await fetchTv("/api/movies/movie1", { method: "DELETE" });
  assert.equal(denied.status, 403);
  assert.match((await denied.json()).error, /delete/i);
});

test("TV provider requests use the edge function and propagate failures", async () => {
  const calls = [];
  const fetchTv = createTvFetch(
    async (url, init) => {
      calls.push({ url: new URL(url), init });
      return Response.json({ error: "Unavailable" }, { status: 503 });
    },
    "https://example.supabase.co",
    "public-key",
  );

  for (const kind of ["details", "megogo"]) {
    const response = await fetchTv(`/api/movies/movie1/${kind}`);
    assert.equal(response.status, 503);
    const call = calls.at(-1);
    assert.equal(call.url.pathname, "/functions/v1/tv-lookup");
    assert.equal(call.url.searchParams.get("id"), "movie1");
    assert.equal(call.url.searchParams.get("kind"), kind);
  }
});

test("TV does not request YouTube availability", async () => {
  let called = false;
  const fetchTv = createTvFetch(
    async () => {
      called = true;
      return Response.json({});
    },
    "https://example.supabase.co",
    "public-key",
  );
  const response = await fetchTv("/api/movies/movie1/youtube");
  assert.equal(response.status, 404);
  assert.equal(called, false);
});

test("unrelated fetches are not rewritten", async () => {
  const fetchTv = createTvFetch(
    async (url) => Response.json({ url }),
    "https://example.supabase.co",
    "public-key",
  );
  const response = await fetchTv("https://other.example/api/movies");
  assert.deepEqual(await response.json(), {
    url: "https://other.example/api/movies",
  });
});
