import assert from "node:assert/strict";
import test from "node:test";
import { findMegogoTitle } from "../src/lib/megogo.ts";

const movie = { title: "Dune", releaseYear: 2021, mediaType: "MOVIE" };
const card = (id, year = 2021, title = "Дюна") => `
  <div class="card videoItem" data-obj-id="${id}" data-title="${title}">
    <a href="/ua/view/${id}-dune.html"></a>
    <span class="video-year">${year}</span>
  </div>`;
const search = (cards, next = "") =>
  new Response(`<html data-geo="ua"><section class="searchVideoCatalog_v1">${cards}
    ${next ? `<a data-page-more="${next}"></a>` : ""}
  </section></html>`);
const detail = (name = "Dune", type = "video.movie", regions = ["ua"]) =>
  new Response(
    `<script type="application/ld+json">${JSON.stringify({
      "@type": "VideoObject",
      name: "Дюна",
      alternativeHeadline: name,
      regionsAllowed: regions,
    })}</script><meta property="og:type" content="${type}">`,
  );

test("MEGOGO matches title, year, type and Ukrainian availability", async () => {
  const calls = [];
  const result = await findMegogoTitle(movie, async (url, options) => {
    calls.push(url.href);
    assert.equal(options.redirect, "error");
    if (url.pathname === "/ua/search-extended") {
      assert.equal(url.searchParams.get("q"), "Dune");
      return search(
        card(1, 1984) +
          card(2) +
          card(3) +
          card(4) +
          card(5, 2021, "Дюна (Трейлер)"),
      );
    }
    if (url.pathname.includes("/2-")) return detail("Dune", "video.episode");
    if (url.pathname.includes("/3-"))
      return detail("Dune", "video.movie", ["pl"]);
    return detail();
  });
  assert.equal(result, "https://megogo.net/ua/view/4-dune.html");
  assert.equal(
    calls.some((url) => url.includes("/1-")),
    false,
  );
  assert.equal(
    calls.some((url) => url.includes("/5-")),
    false,
  );
});

test("MEGOGO follows search pages and rejects ambiguous matches", async () => {
  const result = await findMegogoTitle(movie, async (url) => {
    if (url.pathname === "/ua/search-extended") {
      return url.searchParams.has("pageToken")
        ? search(card(2) + card(3))
        : search(card(1, 1984), "next");
    }
    return detail();
  });
  assert.equal(result, null);
});

test("MEGOGO reports provider errors rather than false absence", async () => {
  assert.equal(
    await findMegogoTitle(
      movie,
      async () =>
        new Response(
          '<html data-geo="ua"><div class="search-not-found js-search-not-found"></div></html>',
        ),
    ),
    null,
  );
  await assert.rejects(
    findMegogoTitle(movie, async () => new Response("broken")),
    /unrecognized search/,
  );
  await assert.rejects(
    findMegogoTitle(
      movie,
      async () => new Response("offline", { status: 503 }),
    ),
    /HTTP 503/,
  );
  await assert.rejects(
    findMegogoTitle(movie, async (url) =>
      url.pathname === "/ua/search-extended"
        ? search(card(1))
        : new Response("broken"),
    ),
    /unrecognized title/,
  );
});

test("MEGOGO reports an incomplete regional catalog instead of false absence", async () => {
  for (const html of [
    '<html data-geo="de"><div class="search-not-found js-search-not-found"></div></html>',
    '<html><div class="search-not-found js-search-not-found"></div></html>',
  ]) {
    await assert.rejects(
      findMegogoTitle(movie, async () => new Response(html)),
      /Ukrainian catalog cannot be checked/,
    );
  }
});

test("MEGOGO keeps a confirmed Ukrainian match from another catalog", async () => {
  const result = await findMegogoTitle(movie, async (url) =>
    url.pathname === "/ua/search-extended"
      ? new Response(
          `<html data-geo="de"><section class="searchVideoCatalog_v1">${card(1)}</section></html>`,
        )
      : detail(),
  );
  assert.equal(result, "https://megogo.net/ua/view/1-dune.html");
});
