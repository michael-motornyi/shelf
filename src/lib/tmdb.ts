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
  original_language: z.string().optional(),
});

const SearchResultsSchema = z.object({
  results: z.array(TitleResultSchema),
});

const AlternativeTitlesSchema = z.object({
  id: z.number().int().positive(),
  titles: z.array(z.object({ title: z.string() })).optional(),
  results: z.array(z.object({ title: z.string() })).optional(),
});

const TranslationsSchema = z.object({
  id: z.number().int().positive(),
  translations: z.array(
    z.object({
      iso_639_1: z.string(),
      iso_3166_1: z.string(),
      data: z.object({
        title: z.string().nullable().optional(),
        name: z.string().nullable().optional(),
      }),
    }),
  ),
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

async function findTmdbTitleMatches(
  movie: MovieIdentity,
  accessToken: string,
  request: typeof fetch = fetch,
) {
  if (movie.tmdbId) {
    return [
      await loadTmdbTitle(movie.tmdbId, movie.mediaType, accessToken, request),
    ];
  }
  const isMovie = movie.mediaType === "MOVIE";
  const url = new URL(
    `https://api.themoviedb.org/3/search/${isMovie ? "movie" : "tv"}`,
  );
  url.searchParams.set("query", movie.title);
  url.searchParams.set("include_adult", "false");
  const normalizedTitle = normalizeTitle(movie.title);
  if (!normalizedTitle) return [];

  const isCyrillic = /\p{Script=Cyrillic}/u.test(movie.title);
  const languages = isCyrillic ? [null, "uk-UA", "ru-RU"] : [null];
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
  const candidates = results;
  const matches = candidates.filter((result) => {
    const titles = isMovie
      ? [result.title, result.original_title]
      : [result.name, result.original_name];
    return titles.some(
      (title) => title && normalizeTitle(title) === normalizedTitle,
    );
  });

  if (isCyrillic) {
    const candidatesById = new Map<number, (typeof candidates)[number]>();
    for (const candidate of candidates) {
      if (!candidate.id)
        throw new Error("TMDB returned a title without an ID.");
      if (
        !matches.some((match) => match.id === candidate.id) &&
        !candidatesById.has(candidate.id)
      ) {
        candidatesById.set(candidate.id, candidate);
      }
    }
    const alternativeMatches = await Promise.all(
      [...candidatesById.values()].map(async (candidate) => {
        const response = await request(
          `https://api.themoviedb.org/3/${isMovie ? "movie" : "tv"}/${candidate.id}/alternative_titles`,
          {
            headers: { Authorization: `Bearer ${accessToken}` },
            signal: AbortSignal.timeout(10000),
            cache: "no-store",
          },
        );
        if (!response.ok) {
          throw new Error(
            `TMDB alternative titles failed (HTTP ${response.status}).`,
          );
        }
        const data = AlternativeTitlesSchema.parse(await response.json());
        if (data.id !== candidate.id) {
          throw new Error("TMDB returned a different title.");
        }
        const titles = isMovie ? data.titles : data.results;
        if (!titles)
          throw new Error("TMDB returned incomplete alternative titles.");
        return titles.some(
          (title) => normalizeTitle(title.title) === normalizedTitle,
        )
          ? candidate
          : null;
      }),
    );
    matches.push(...alternativeMatches.filter((match) => match !== null));
  }

  const uniqueMatches = matches.filter(
    (result, index) =>
      !result.id ||
      matches.findIndex((other) => other.id === result.id) === index,
  );
  return uniqueMatches.map((match) => {
    if (match.id && !match.poster_path) {
      const poster = results.find(
        (result) => result.id === match.id && result.poster_path,
      )?.poster_path;
      if (poster) return { ...match, poster_path: poster };
    }
    return match;
  });
}

async function findTmdbTitle(
  movie: MovieIdentity,
  accessToken: string,
  request: typeof fetch = fetch,
) {
  const matches = await findTmdbTitleMatches(movie, accessToken, request);
  return matches.length === 1 ? matches[0] : null;
}

export async function findTmdbCandidates(
  movie: MovieIdentity,
  accessToken: string,
  request: typeof fetch = fetch,
) {
  const matches = await findTmdbTitleMatches(movie, accessToken, request);
  return matches.map((match) => searchResult(match, movie.mediaType));
}

export async function resolveTmdbEnglishTitle(
  movie: MovieIdentity,
  accessToken: string,
  request: typeof fetch = fetch,
) {
  const match = await findTmdbTitle(movie, accessToken, request);
  if (!match) return null;
  if (!match.id) throw new Error("TMDB returned a title without an ID.");
  const id = match.id;
  const kind = movie.mediaType === "MOVIE" ? "movie" : "tv";
  const getSupplement = async (endpoint: string) => {
    const response = await request(
      `https://api.themoviedb.org/3/${kind}/${id}/${endpoint}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(10000),
        cache: "no-store",
      },
    );
    if (!response.ok)
      throw new Error(`TMDB ${endpoint} failed (HTTP ${response.status}).`);
    return response.json();
  };
  const [detail, translationsData, alternativesData] = await Promise.all([
    loadTmdbTitle(id, movie.mediaType, accessToken, request),
    getSupplement("translations"),
    getSupplement("alternative_titles"),
  ]);
  const translations = TranslationsSchema.parse(translationsData);
  const alternatives = AlternativeTitlesSchema.parse(alternativesData);
  if (translations.id !== id || alternatives.id !== id)
    throw new Error("TMDB returned a different title.");
  const alternativeTitles =
    movie.mediaType === "MOVIE" ? alternatives.titles : alternatives.results;
  if (!alternativeTitles)
    throw new Error("TMDB returned incomplete alternative titles.");
  const localizedTitle = (entry: (typeof translations.translations)[number]) =>
    movie.mediaType === "MOVIE" ? entry.data.title : entry.data.name;
  const english = translations.translations
    .filter(
      (entry) => entry.iso_639_1 === "en" && localizedTitle(entry)?.trim(),
    )
    .sort(
      (a, b) => Number(b.iso_3166_1 === "US") - Number(a.iso_3166_1 === "US"),
    );
  const title =
    (english[0] && localizedTitle(english[0])?.trim()) ||
    (detail.original_language === "en"
      ? (movie.mediaType === "MOVIE"
          ? detail.original_title
          : detail.original_name
        )?.trim()
      : undefined);
  if (!title) return null;
  const date =
    movie.mediaType === "MOVIE" ? detail.release_date : detail.first_air_date;
  return {
    tmdbId: id,
    title,
    releaseYear:
      movie.releaseYear ??
      (date && /^\d{4}-/.test(date) ? Number(date.slice(0, 4)) : null),
    mediaType: movie.mediaType,
    aliases: [
      title,
      movie.title,
      ...translations.translations.flatMap((entry) => {
        const name = localizedTitle(entry)?.trim();
        return name ? [name] : [];
      }),
      ...alternativeTitles.map((entry) => entry.title),
    ].filter((name) => name.trim().length > 0),
  };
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
