export type Movie = {
  id: string;
  title: string;
  releaseYear: number | null;
  mediaType: "MOVIE" | "TV_SHOW";
  watched: boolean;
};

export type MovieFilters = {
  search: string;
  watched: "all" | "watched" | "unwatched";
  genres: string[];
  mediaType: string;
  availableOnly: boolean;
  sources: string[];
};

export function matchesMovieFilters(
  movie: Movie,
  filters: MovieFilters,
  genres: readonly string[] = [],
  availableSources: readonly string[] = [],
) {
  return (
    (filters.watched === "all" ||
      movie.watched === (filters.watched === "watched")) &&
    movie.title.toLowerCase().includes(filters.search.trim().toLowerCase()) &&
    (filters.genres.length === 0 ||
      filters.genres.some((genre) => genres.includes(genre))) &&
    (!filters.mediaType || movie.mediaType === filters.mediaType) &&
    (!filters.availableOnly || availableSources.length > 0) &&
    (filters.sources.length === 0 ||
      filters.sources.some((source) => availableSources.includes(source)))
  );
}
