import { z } from "zod";
import type { Movie } from "./movie-filters.ts";
import { normalizeTitle } from "./movie-title.ts";

const website = "https://filmix.gg";
const YearSchema = z.union([
  z.number().int().min(0).max(3000),
  z
    .string()
    .regex(/^\d{4}$/)
    .transform(Number),
]);
const IdentitySchema = z.object({
  id: z.number().int().positive(),
  title: z.string(),
  year: YearSchema,
  quality: z.string().optional(),
});
const SuggestionsSchema = z.object({
  posts: z.array(
    IdentitySchema.extend({
      original_name: z.string().nullable().optional(),
      link: z.string(),
    }),
  ),
});
const AndroidResultsSchema = z.array(
  IdentitySchema.extend({
    original_title: z.string().nullable().optional(),
    section: z.number().int(),
    alt_name: z.string().regex(/^[a-zA-Z0-9_-]+$/),
  }),
);

type Identity = Pick<Movie, "title" | "releaseYear" | "mediaType">;
type Candidate = {
  id: number;
  titles: (string | null | undefined)[];
  year: number;
  mediaType: Identity["mediaType"] | null;
  url: string;
  quality?: string;
};

function apiOrigin(value: string) {
  const url = new URL(value);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      "Filmix API origins must be HTTP(S) origins without credentials or paths.",
    );
  }
  return url.origin;
}

async function loadCandidates(
  origin: string,
  query: string,
  android: boolean,
  request: typeof fetch,
): Promise<Candidate[]> {
  const url = new URL(
    android ? "/api/v2/search" : "/api/v2/suggestions",
    origin,
  );
  url.searchParams.set(android ? "story" : "search_word", query);
  if (android) {
    // The guest catalog requires device metadata, not a paired account token.
    for (const [key, value] of Object.entries({
      app_lang: "ru_RU",
      user_dev_apk: "2.2.15",
      user_dev_id: "family-movie-shelf",
      user_dev_name: "Family movie shelf",
      user_dev_os: "14",
      user_dev_vendor: "Generic",
      user_dev_token: "",
    })) {
      url.searchParams.set(key, value);
    }
  }
  const response = await request(url, {
    headers: {
      Accept: "application/json",
      ...(!android && {
        Referer: `${website}/`,
        "X-Requested-With": "XMLHttpRequest",
      }),
    },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok)
    throw new Error(`Filmix catalog lookup failed (HTTP ${response.status}).`);
  const data: unknown = await response.json();
  if (android) {
    return AndroidResultsSchema.parse(data).map((item) => ({
      id: item.id,
      titles: [item.title, item.original_title],
      year: item.year,
      mediaType: [0, 14].includes(item.section)
        ? "MOVIE"
        : [7, 93].includes(item.section)
          ? "TV_SHOW"
          : null,
      url: `${website}/${item.id}-${item.alt_name}.html`,
      quality: item.quality,
    }));
  }
  return SuggestionsSchema.parse(data).posts.map((item) => {
    const link = new URL(item.link);
    if (
      link.origin !== website ||
      link.username ||
      link.password ||
      link.search ||
      link.hash ||
      !new RegExp(`/${item.id}-[^/]+\\.html$`).test(link.pathname)
    ) {
      throw new Error("Filmix returned an invalid title link.");
    }
    const section = link.pathname.split("/")[1];
    return {
      id: item.id,
      titles: [item.title, item.original_name],
      year: item.year,
      mediaType: ["film", "mults"].includes(section)
        ? "MOVIE"
        : ["seria", "multser"].includes(section)
          ? "TV_SHOW"
          : null,
      url: link.href,
      quality: item.quality,
    };
  });
}

export async function findFilmixTitle(
  movie: Identity,
  apiOrigins: readonly string[] = ["http://filmixapp.cyou"],
  request: typeof fetch = fetch,
): Promise<string | null> {
  const origins = [...new Set(apiOrigins.map(apiOrigin))];
  const normalized = normalizeTitle(movie.title);
  if (!normalized) throw new Error("A title is required to check Filmix.");
  const failures: unknown[] = [];
  for (const source of [
    { origin: website, android: false },
    ...origins.map((origin) => ({ origin, android: true })),
  ]) {
    try {
      const candidates = await loadCandidates(
        source.origin,
        movie.title,
        source.android,
        request,
      );
      const matches = [
        ...new Map(
          candidates
            .filter(
              (candidate) =>
                candidate.mediaType === movie.mediaType &&
                (movie.releaseYear === null ||
                  candidate.year === movie.releaseYear) &&
                !/trailer|трейлер|анонс/iu.test(candidate.quality ?? "") &&
                candidate.titles.some(
                  (title) => title && normalizeTitle(title) === normalized,
                ),
            )
            .map((candidate) => [candidate.id, candidate]),
        ).values(),
      ];
      if (matches.length > 1) return null;
      if (matches.length === 1) return matches[0].url;
    } catch (error) {
      console.warn("Filmix catalog source unavailable:", source.origin, error);
      failures.push(error);
    }
  }
  if (failures.length) {
    throw new AggregateError(
      failures,
      "Filmix availability could not be fully checked.",
    );
  }
  return null;
}
