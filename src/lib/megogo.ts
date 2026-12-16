import { z } from "zod";
import type { Movie } from "./movie-filters.ts";
import { normalizeTitle } from "./movie-title.ts";

const website = "https://megogo.net";
export class MegogoCatalogRegionError extends Error {
  constructor() {
    super("MEGOGO's Ukrainian catalog cannot be checked from this location.");
    this.name = "MegogoCatalogRegionError";
  }
}

const VideoSchema = z.object({
  "@type": z.literal("VideoObject"),
  name: z.string(),
  alternativeHeadline: z.string().optional(),
  regionsAllowed: z.array(z.string()),
});

export async function findMegogoTitle(
  movie: Pick<Movie, "title" | "releaseYear" | "mediaType">,
  request: typeof fetch = fetch,
): Promise<string | null> {
  const title = normalizeTitle(movie.title);
  if (!title) throw new Error("A title is required to check MEGOGO.");
  const signal = AbortSignal.timeout(15000);
  const matches = new Set<string>();
  const tokens = new Set<string>();
  let token: string | null = null;
  let incompleteRegion = false;
  const noMatch = () => {
    if (incompleteRegion) throw new MegogoCatalogRegionError();
    return null;
  };

  for (let page = 0; page < 5; page++) {
    const url = new URL("/ua/search-extended", website);
    url.searchParams.set("q", movie.title);
    url.searchParams.set("tab", "video");
    if (token) url.searchParams.set("pageToken", token);
    const response = await request(url, {
      cache: "no-store",
      redirect: "error",
      signal,
    });
    if (!response.ok)
      throw new Error(
        `MEGOGO catalog lookup failed (HTTP ${response.status}).`,
      );
    const html = await response.text();
    const region = html.match(/<html\b[^>]*\bdata-geo="([^"]+)"/i)?.[1];
    if (region?.toLowerCase() !== "ua") incompleteRegion = true;
    const section = html.match(
      /<section\b[^>]*\bsearchVideoCatalog_v1\b[^>]*>[\s\S]*?<\/section>/,
    )?.[0];
    if (!section) {
      if (html.includes("search-not-found js-search-not-found")) break;
      throw new Error("MEGOGO returned an unrecognized search page.");
    }

    const cards = section.split(/<div class="card videoItem\b/).slice(1);
    if (cards.length === 0)
      throw new Error("MEGOGO returned an unrecognized search page.");
    const candidates = cards.flatMap((card) => {
      if (card.slice(0, card.indexOf(">")).includes("video-item-catchup"))
        return [];
      const id = card.match(/\bdata-obj-id="(\d+)"/)?.[1];
      const cardTitle = card.match(/\bdata-title="([^"]*)"/)?.[1];
      const path = card.match(
        /href="(\/ua\/view\/\d+-[a-zA-Z0-9_-]+\.html)"/,
      )?.[1];
      const year = card.match(/<span class="video-year">\s*(\d{4})/)?.[1];
      if (card.includes('href="/ua/sport/')) return [];
      if (!id || !cardTitle || !path || !path.startsWith(`/ua/view/${id}-`))
        throw new Error("MEGOGO returned an invalid catalog entry.");
      if (/\((?:trailer|трейлер|анонс)\)/iu.test(cardTitle)) return [];
      return movie.releaseYear !== null &&
        (!year || Number(year) !== movie.releaseYear)
        ? []
        : [path];
    });

    for (let index = 0; index < candidates.length; index += 5) {
      const results = await Promise.all(
        candidates.slice(index, index + 5).map(async (path) => {
          const detail = await request(new URL(path, website), {
            cache: "no-store",
            redirect: "error",
            signal,
          });
          if (!detail.ok)
            throw new Error(
              `MEGOGO title lookup failed (HTTP ${detail.status}).`,
            );
          const body = await detail.text();
          const data = body.match(
            /<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/,
          )?.[1];
          const type = body.match(
            /<meta property="og:type" content="([^"]+)"/,
          )?.[1];
          if (!data || !type)
            throw new Error("MEGOGO returned an unrecognized title page.");
          const video = VideoSchema.parse(JSON.parse(data));
          const mediaType =
            type === "video.movie"
              ? "MOVIE"
              : type === "video.episode"
                ? "TV_SHOW"
                : null;
          return mediaType === movie.mediaType &&
            video.regionsAllowed.includes("ua") &&
            [video.name, video.alternativeHeadline].some(
              (name) => name && normalizeTitle(name) === title,
            )
            ? `${website}${path}`
            : null;
        }),
      );
      for (const result of results) if (result) matches.add(result);
      if (matches.size > 1) return noMatch();
    }
    if (matches.size === 1) return [...matches][0];
    token = section.match(/\bdata-page-more="([^"]+)"/)?.[1] ?? null;
    if (!token) return noMatch();
    if (tokens.has(token))
      throw new Error("MEGOGO returned a repeated search cursor.");
    tokens.add(token);
  }
  if (token) throw new Error("MEGOGO search has too many results to check.");
  return noMatch();
}
