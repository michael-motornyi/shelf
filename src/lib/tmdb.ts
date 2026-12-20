import { z } from "zod";
import { normalizeTitle } from "./movie-title.ts";

type MovieIdentity = {
  tmdbId?: number | null;
  title: string;
  releaseYear: number | null;
  mediaType: "MOVIE" | "TV_SHOW";
};

const TitleResultSchema = z.object({
  id: z.number().int().positive().optional(),
  poster_path: z.string().nullable().optional(),
  title: z.string().optional(),
  original_title: z.string().optional(),
  name: z.string().optional(),
  original_name: z.string().optional(),
  release_date: z.string().optional(),
  first_air_date: z.string().optional(),
  popularity: z.number().nonnegative().optional(),
});

const SearchResultsSchema = z.object({
  results: z.array(TitleResultSchema),
});

export type TmdbSearchResult = {
  tmdbId: number;
  title: string;
  releaseYear: number | null;
  mediaType: "MOVIE" | "TV_SHOW";
  posterUrl: string | null;
};

function searchResult(
  result: z.infer<typeof TitleResultSchema>,
  mediaType: MovieIdentity["mediaType"],
): TmdbSearchResult {
  const title = mediaType === "MOVIE" ? result.title : result.name;
  if (!result.id || !title)
    throw new Error("TMDB returned an incomplete title.");
  const date =
    mediaType === "MOVIE" ? result.release_date : result.first_air_date;
  return {
    tmdbId: result.id,
    title,
    releaseYear: date && /^\d{4}-/.test(date) ? Number(date.slice(0, 4)) : null,
    mediaType,
    posterUrl: result.poster_path ? tmdbImageUrl(result.poster_path) : null,
  };
}

async function loadTmdbTitle(
  tmdbId: number,
  mediaType: MovieIdentity["mediaType"],
  accessToken: string,
  request: typeof fetch,
) {
  const response = await request(
    `https://api.themoviedb.org/3/${mediaType === "MOVIE" ? "movie" : "tv"}/${tmdbId}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10000),
      cache: "no-store",
    },
  );
  if (!response.ok)
    throw new Error(`TMDB title lookup failed (HTTP ${response.status}).`);
  const result = TitleResultSchema.parse(await response.json());
  if (result.id !== tmdbId) throw new Error("TMDB returned a different title.");
  return result;
}

export async function getTmdbTitle(
  tmdbId: number,
  mediaType: MovieIdentity["mediaType"],
  accessToken: string,
  request: typeof fetch = fetch,
) {
  return searchResult(
    await loadTmdbTitle(tmdbId, mediaType, accessToken, request),
    mediaType,
  );
}

export async function searchTmdbTitles(
  query: string,
  accessToken: string,
  request: typeof fetch = fetch,
): Promise<TmdbSearchResult[]> {
  const url = new URL("https://api.themoviedb.org/3/search/multi");
  url.searchParams.set("query", query);
  url.searchParams.set("include_adult", "false");
  const response = await request(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(10000),
    cache: "no-store",
  });
  if (!response.ok)
    throw new Error(`TMDB search failed (HTTP ${response.status}).`);
  const data = z
    .object({
      results: z.array(TitleResultSchema.extend({ media_type: z.string() })),
    })
    .parse(await response.json());
  return data.results
    .filter(
      (result) => result.media_type === "movie" || result.media_type === "tv",
    )
    .map((result) =>
      searchResult(result, result.media_type === "movie" ? "MOVIE" : "TV_SHOW"),
    );
}

async function findTmdbTitle(
  movie: MovieIdentity,
  accessToken: string,
  request: typeof fetch = fetch,
) {
  if (movie.tmdbId) {
    return loadTmdbTitle(movie.tmdbId, movie.mediaType, accessToken, request);
  }
  const isMovie = movie.mediaType === "MOVIE";
  const url = new URL(
    `https://api.themoviedb.org/3/search/${isMovie ? "movie" : "tv"}`,
  );
  url.searchParams.set("query", movie.title);
  url.searchParams.set("include_adult", "false");
  if (movie.releaseYear !== null) {
    url.searchParams.set(
      isMovie ? "primary_release_year" : "first_air_date_year",
      String(movie.releaseYear),
    );
  }

  const normalizedTitle = normalizeTitle(movie.title);
  if (!normalizedTitle) return null;

  const languages = /\p{Script=Cyrillic}/u.test(movie.title)
    ? [null, "uk-UA", "ru-RU"]
    : [null];
  const searches = await Promise.all(
    languages.map(async (language) => {
      const searchUrl = new URL(url);
      if (language) searchUrl.searchParams.set("language", language);
      const response = await request(searchUrl, {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(10000),
        cache: "no-store",
      });
      if (!response.ok) {
        throw new Error(`TMDB search failed (HTTP ${response.status}).`);
      }
      return SearchResultsSchema.parse(await response.json()).results;
    }),
  );
  const results = searches.flat();
  const matches = results.filter((result) => {
    const titles = isMovie
      ? [result.title, result.original_title]
      : [result.name, result.original_name];
    const year = isMovie ? result.release_date : result.first_air_date;
    return (
      titles.some(
        (title) => title && normalizeTitle(title) === normalizedTitle,
      ) &&
      (movie.releaseYear === null ||
        year?.slice(0, 4) === String(movie.releaseYear))
    );
  });

  const uniqueMatches = matches.filter(
    (result, index) =>
      !result.id ||
      matches.findIndex((other) => other.id === result.id) === index,
  );
  let match = uniqueMatches.length === 1 ? uniqueMatches[0] : undefined;
  if (
    uniqueMatches.length > 1 &&
    movie.releaseYear !== null &&
    uniqueMatches.every((result) => result.popularity !== undefined)
  ) {
    const ranked = [...uniqueMatches].sort(
      (a, b) => (b.popularity ?? 0) - (a.popularity ?? 0),
    );
    const [first, second] = ranked;
    if (
      first.popularity !== undefined &&
      second.popularity !== undefined &&
      first.popularity >= 10 &&
      first.popularity >= second.popularity * 10
    ) {
      match = first;
    }
  }
  if (match?.id && !match.poster_path) {
    const poster = results.find(
      (result) => result.id === match?.id && result.poster_path,
    )?.poster_path;
    if (poster) match = { ...match, poster_path: poster };
  }
  return match ?? null;
}

function tmdbImageUrl(imagePath: string, size: "w500" | "original" = "w500") {
  if (!/^\/[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$/i.test(imagePath)) {
    throw new Error("TMDB returned an invalid poster path or image path.");
  }
  return `https://image.tmdb.org/t/p/${size}${imagePath}`;
}

export async function findTmdbPoster(
  movie: MovieIdentity,
  accessToken: string,
  request: typeof fetch = fetch,
): Promise<string | null> {
  const match = await findTmdbTitle(movie, accessToken, request);
  return match?.poster_path ? tmdbImageUrl(match.poster_path) : null;
}

const ImagesSchema = z.object({
  backdrops: z.array(z.object({ file_path: z.string() })),
  posters: z.array(z.object({ file_path: z.string() })),
});

export async function findTmdbImages(
  movie: MovieIdentity,
  accessToken: string,
  request: typeof fetch = fetch,
): Promise<string[]> {
  const match = await findTmdbTitle(movie, accessToken, request);
  if (!match) return [];
  if (!match.id) throw new Error("TMDB returned a title without an ID.");

  const mediaType = movie.mediaType === "MOVIE" ? "movie" : "tv";
  const response = await request(
    `https://api.themoviedb.org/3/${mediaType}/${match.id}/images`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10000),
      cache: "no-store",
    },
  );
  if (!response.ok) {
    throw new Error(`TMDB images failed (HTTP ${response.status}).`);
  }
  const data = ImagesSchema.parse(await response.json());
  const paths = [...data.backdrops, ...data.posters].map(
    (image) => image.file_path,
  );
  return [...new Set(paths)]
    .slice(0, 20)
    .map((path) => tmdbImageUrl(path, "original"));
}

const NamedItemSchema = z.object({ name: z.string() });
const VideoSchema = z.object({
  key: z.string(),
  official: z.boolean().optional(),
  site: z.string(),
  type: z.string(),
});
const DetailsSchema = z.object({
  id: z.number().int().positive(),
  title: z.string().optional(),
  name: z.string().optional(),
  overview: z.string().nullable(),
  tagline: z.string().nullable().optional(),
  release_date: z.string().optional(),
  first_air_date: z.string().optional(),
  runtime: z.number().int().nonnegative().nullable().optional(),
  episode_run_time: z.array(z.number().int().nonnegative()).optional(),
  number_of_seasons: z.number().int().nonnegative().optional(),
  number_of_episodes: z.number().int().nonnegative().optional(),
  status: z.string(),
  original_language: z.string(),
  genres: z.array(NamedItemSchema),
  production_countries: z.array(NamedItemSchema),
  vote_average: z.number().min(0).max(10),
  vote_count: z.number().int().nonnegative(),
  created_by: z.array(NamedItemSchema).optional(),
  "watch/providers": z.object({
    results: z.object({
      UA: z
        .object({
          flatrate: z
            .array(z.object({ provider_id: z.number().int().positive() }))
            .optional(),
        })
        .optional(),
    }),
  }),
  videos: z
    .object({
      results: z.array(VideoSchema),
    })
    .optional(),
  credits: z.object({
    cast: z.array(
      z.object({
        id: z.number().int().positive(),
        name: z.string(),
        character: z.string(),
        profile_path: z.string().nullable().optional(),
      }),
    ),
    crew: z.array(z.object({ name: z.string(), job: z.string() })),
  }),
});

export type TmdbDetails = {
  title: string;
  posterUrl: string | null;
  url: string;
  mediaType: "MOVIE" | "TV_SHOW";
  synopsis: string | null;
  tagline: string | null;
  releaseDate: string | null;
  runtime: number | null;
  seasons: number | null;
  episodes: number | null;
  status: string;
  language: string;
  genres: string[];
  countries: string[];
  rating: number | null;
  voteCount: number;
  netflixAvailable: boolean;
  trailerKey: string | null;
  directors: string[];
  creators: string[];
  cast: {
    id: number;
    name: string;
    character: string;
    photoUrl: string | null;
  }[];
};

export async function findTmdbDetails(
  movie: MovieIdentity,
  accessToken: string,
  request: typeof fetch = fetch,
): Promise<TmdbDetails | null> {
  const match = await findTmdbTitle(movie, accessToken, request);
  if (!match) return null;
  if (!match.id) throw new Error("TMDB returned a title without an ID.");

  const mediaType = movie.mediaType === "MOVIE" ? "movie" : "tv";
  const response = await request(
    `https://api.themoviedb.org/3/${mediaType}/${match.id}?append_to_response=credits,watch/providers,videos`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10000),
      cache: "no-store",
    },
  );
  if (!response.ok)
    throw new Error(`TMDB details failed (HTTP ${response.status}).`);
  const details = DetailsSchema.parse(await response.json());
  const title = mediaType === "movie" ? details.title : details.name;
  if (!title) throw new Error("TMDB returned details without a title.");
  const trailers =
    details.videos?.results.filter(
      (video) =>
        video.site === "YouTube" &&
        video.type === "Trailer" &&
        /^[A-Za-z0-9_-]{11}$/.test(video.key),
    ) ?? [];
  const trailer = trailers.find((video) => video.official) ?? trailers[0];

  return {
    title,
    posterUrl: match.poster_path ? tmdbImageUrl(match.poster_path) : null,
    url: `https://www.themoviedb.org/${mediaType}/${details.id}`,
    mediaType: movie.mediaType,
    synopsis: details.overview || null,
    tagline: details.tagline || null,
    releaseDate:
      (mediaType === "movie" ? details.release_date : details.first_air_date) ||
      null,
    runtime:
      (mediaType === "movie"
        ? details.runtime
        : details.episode_run_time?.[0]) || null,
    seasons: details.number_of_seasons ?? null,
    episodes: details.number_of_episodes ?? null,
    status: details.status,
    language: details.original_language,
    genres: details.genres.map((genre) => genre.name),
    countries: details.production_countries.map((country) => country.name),
    rating: details.vote_count > 0 ? details.vote_average : null,
    voteCount: details.vote_count,
    netflixAvailable:
      details["watch/providers"].results.UA?.flatrate?.some(
        (provider) => provider.provider_id === 8,
      ) ?? false,
    trailerKey: trailer?.key ?? null,
    directors: [
      ...new Set(
        details.credits.crew
          .filter((person) => person.job === "Director")
          .map((person) => person.name),
      ),
    ],
    creators: details.created_by?.map((person) => person.name) ?? [],
    cast: details.credits.cast.slice(0, 12).map((person) => ({
      id: person.id,
      name: person.name,
      character: person.character,
      photoUrl: person.profile_path ? tmdbImageUrl(person.profile_path) : null,
    })),
  };
}
