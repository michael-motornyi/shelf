import assert from "node:assert/strict";
import test from "node:test";
import { watchMovieCollection } from "../src/lib/movie-collection-refresh.ts";

const tick = () => new Promise((resolve) => setImmediate(resolve));

function setup(t, fetch) {
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  const window = new EventTarget();
  const document = new EventTarget();
  document.visibilityState = "visible";
  let interval;
  window.setInterval = (callback, delay) => {
    assert.equal(delay, 30_000);
    interval = callback;
    return 1;
  };
  window.clearInterval = () => {
    interval = undefined;
  };
  globalThis.window = window;
  globalThis.document = document;
  t.mock.method(globalThis, "fetch", fetch);
  t.after(() => {
    globalThis.window = previousWindow;
    globalThis.document = previousDocument;
  });
  return { window, document, interval: () => interval?.() };
}

test("refreshes visible collections, reports errors, and recovers", async (t) => {
  const results = [];
  const errors = [];
  let calls = 0;
  const env = setup(t, async (_url, init) => {
    calls++;
    assert.equal(init.cache, "no-store");
    if (calls === 2) {
      return Response.json({ error: "Offline" }, { status: 503 });
    }
    return Response.json({ movies: [{ id: String(calls) }] });
  });
  const watcher = watchMovieCollection(
    (movies) => results.push(movies),
    (message) => errors.push(message),
  );
  await tick();
  env.document.visibilityState = "hidden";
  env.interval();
  await tick();
  assert.equal(calls, 1);
  env.document.visibilityState = "visible";
  env.document.dispatchEvent(new Event("visibilitychange"));
  await tick();
  assert.deepEqual(errors, ["Offline"]);
  env.window.dispatchEvent(new Event("online"));
  await tick();
  assert.deepEqual(results, [[{ id: "1" }], [{ id: "3" }]]);
  env.interval();
  await tick();
  assert.equal(calls, 4);
  watcher.stop();
  env.window.dispatchEvent(new Event("focus"));
  assert.equal(calls, 4);
});

test("forced refresh supersedes stale responses and stop prevents updates", async (t) => {
  const requests = [];
  const results = [];
  const errors = [];
  const env = setup(
    t,
    (_url, init) =>
      new Promise((resolve) => requests.push({ resolve, signal: init.signal })),
  );
  const watcher = watchMovieCollection(
    (movies) => results.push(movies),
    (message) => errors.push(message),
  );
  env.window.dispatchEvent(new Event("focus"));
  assert.equal(requests.length, 1);
  watcher.refresh();
  assert.equal(requests[0].signal.aborted, true);
  requests[1].resolve(Response.json({ movies: [{ id: "new" }] }));
  await tick();
  requests[0].resolve(Response.json({ movies: [{ id: "old" }] }));
  await tick();
  assert.deepEqual(results, [[{ id: "new" }]]);
  watcher.refresh();
  watcher.stop();
  requests[2].resolve(Response.json({ movies: [] }));
  await tick();
  assert.deepEqual(results, [[{ id: "new" }]]);
  assert.deepEqual(errors, []);
});
