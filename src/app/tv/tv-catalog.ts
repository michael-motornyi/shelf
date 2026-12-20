import type { Movie } from "../../lib/movie-filters.ts";
import type { TmdbDetails } from "../../lib/tmdb.ts";

type SourceCheck =
  | { status: "loading" }
  | { status: "available" | "not_found" }
  | { status: "unavailable"; message: string };

export type CatalogInfo = {
  genreStatus: "loading" | "ready" | "unavailable";
  genres: string[];
  rating: number | null;
  netflix: SourceCheck;
  filmix: SourceCheck;
  uaflix: SourceCheck;
  megogo: SourceCheck;
};

export type CatalogState = Record<string, CatalogInfo>;
export type TvSort = "recent" | "rating" | "name" | "year";

export function sortTvMovies(
  movies: readonly Movie[],
  catalog: CatalogState,
  sort: TvSort,
): Movie[] {
  const sorted = [...movies];
  if (sort === "recent") return sorted;
  return sorted.sort((a, b) => {
    if (sort === "name")
      return a.title.localeCompare(b.title, undefined, {
        sensitivity: "base",
        numeric: true,
      });
    const first = sort === "year" ? a.releaseYear : catalog[a.id]?.rating;
    const second = sort === "year" ? b.releaseYear : catalog[b.id]?.rating;
    if (first == null) return second == null ? 0 : 1;
    if (second == null) return -1;
    return second - first;
  });
}

export function emptyCatalogInfo(): CatalogInfo {
  return {
    genreStatus: "loading",
    genres: [],
    rating: null,
    netflix: { status: "loading" },
    filmix: { status: "loading" },
    uaflix: { status: "loading" },
    megogo: { status: "loading" },
  };
}

export function catalogDetails(
  details: Pick<TmdbDetails, "genres" | "rating" | "netflixAvailable"> | null,
): Pick<CatalogInfo, "genreStatus" | "genres" | "rating" | "netflix"> {
  return {
    genreStatus: "ready",
    genres: details?.genres ?? [],
    rating: details?.rating ?? null,
    netflix: details?.netflixAvailable
      ? { status: "available" }
      : { status: "not_found" },
  };
}

export function ensureCatalogEntry(catalog: CatalogState, id: string) {
  return catalog[id] ? catalog : { ...catalog, [id]: emptyCatalogInfo() };
}
