import { z } from "zod";
import type { Movie } from "./movie-filters.ts";
import { normalizeTitle } from "./movie-title.ts";

const website = "https://app.uafix.net";
const SearchSchema = z.object({
  items: z.array(
    z.object({
      id: z.number().int().positive(),
      name: z.string(),
      name_ua: z.string().nullable().optional(),
      name_original: z.string().nullable().optional(),
      year: z.number().int().min(0).max(3000).nullable(),
      is_series: z.boolean(),
      has_playback: z.boolean().nullable().optional(),
      is_announcement: z.boolean().nullable().optional(),
    }),
  ),
  next_cursor: z.string().min(1).nullable(),
});

export async function findUaflixTitle(
  movie: Pick<Movie, "title" | "releaseYear" | "mediaType">,
  request: typeof fetch = fetch,
): Promise<string | null> {
  const title = normalizeTitle(movie.title);
  if (!title) throw new Error("A title is required to check UAFlix.");
  const matches = new Set<number>();
  const cursors = new Set<string>();
  const signal = AbortSignal.timeout(10000);
  let cursor: string | null = null;
  do {
    signal.throwIfAborted();
    const url = new URL("/v1/search", website);
    url.searchParams.set("q", movie.title);
    url.searchParams.set("limit", "20");
    if (cursor) url.searchParams.set("cursor", cursor);
    const response = await request(url, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      redirect: "error",
      signal,
    });
    if (!response.ok) {
      throw new Error(
        `UAFlix catalog lookup failed (HTTP ${response.status}).`,
      );
    }
    const data = SearchSchema.parse(await response.json());
    for (const item of data.items) {
      if (
        item.has_playback === true &&
        item.is_announcement !== true &&
        item.is_series === (movie.mediaType === "TV_SHOW") &&
        (movie.releaseYear === null || item.year === movie.releaseYear) &&
        [
          item.name,
          item.name_ua,
          item.name_original,
          ...item.name.split(/\s+\/\s+/),
        ].some((name) => name && normalizeTitle(name) === title)
      ) {
        matches.add(item.id);
      }
    }
    if (matches.size > 1) return null;
    cursor = data.next_cursor;
    if (cursor && cursors.has(cursor)) {
      throw new Error("UAFlix returned a repeated search cursor.");
    }
    if (cursor) cursors.add(cursor);
  } while (cursor);
  const [id] = matches;
  return id ? `${website}/title/${id}` : null;
}
