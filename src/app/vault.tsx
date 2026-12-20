"use client";

import {
  Archive,
  Check,
  ChevronDown,
  Film,
  Search,
  Star,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { watchMovieCollection } from "@/lib/movie-collection-refresh";
import { type Movie, matchesMovieFilters } from "@/lib/movie-filters";
import {
  type MovieChoice,
  movieChoiceDetailsUrl,
  movieImportMessage,
} from "@/lib/movie-import";
import type { StreamingAvailability } from "@/lib/streaming-availability";
import type { TmdbDetails } from "@/lib/tmdb";
import { logOut } from "./auth-actions";
import { MovieCarousel } from "./movie-carousel";
import { MovieInfo } from "./movie-info";
import { StreamingBadges } from "./streaming-badges";
import { ThemeToggle } from "./theme-toggle";
import { TitleSearch } from "./title-search";

type PreviewState =
  | { status: "ready"; details: TmdbDetails | null }
  | { status: "unavailable"; message: string };

const availabilityProviders = [
  { id: "filmix", name: "Filmix" },
  { id: "uaflix", name: "UAFlix" },
  { id: "megogo", name: "MEGOGO" },
] as const;
type AvailabilityProvider = (typeof availabilityProviders)[number]["id"];
const streamingSources = [
  "Netflix",
  ...availabilityProviders.map((provider) => provider.name),
];

type UploadResult = {
  name: string;
  status: "added" | "existing" | "choose" | "other" | "failed";
  titles?: string[];
  existing?: string[];
  rejected?: string[];
  choices?: MovieChoice[];
  error?: string;
};

export default function Vault({ authEnabled }: { authEnabled: boolean }) {
  const [movies, setMovies] = useState<Movie[]>([]);
  const [moviesLoading, setMoviesLoading] = useState(true);
  const [moviesError, setMoviesError] = useState("");
  const [previews, setPreviews] = useState<Record<string, PreviewState>>({});
  const [providerAvailability, setProviderAvailability] = useState<
    Record<AvailabilityProvider, Record<string, StreamingAvailability>>
  >({ filmix: {}, uaflix: {}, megogo: {} });
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "watched" | "unwatched">(
    "unwatched",
  );
  const [selectedGenres, setSelectedGenres] = useState<string[]>([]);
  const [mediaType, setMediaType] = useState("");
  const [availableOnly, setAvailableOnly] = useState(false);
  const [selectedSources, setSelectedSources] = useState<string[]>([]);
  const [selected, setSelected] = useState<Movie | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [uploadResults, setUploadResults] = useState<UploadResult[]>([]);
  const [uploadError, setUploadError] = useState("");
  const [choices, setChoices] = useState<MovieChoice[]>([]);
  const [choicesError, setChoicesError] = useState("");
  const [choosing, setChoosing] = useState("");
  const [addedByName, setAddedByName] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const refreshMovies = useRef<(() => void) | null>(null);
  const completedPreviews = useRef(new Set<string>());
  const completedAvailability = useRef(new Set<string>());
  const choicesVersion = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    let requestNumber = 0;
    async function loadChoices() {
      const requestId = ++requestNumber;
      const version = choicesVersion.current;
      try {
        const response = await fetch("/api/movie-choices", {
          cache: "no-store",
          signal: controller.signal,
        });
        const data: { choices?: MovieChoice[]; error?: string } =
          await response.json();
        if (!response.ok || !data.choices)
          throw new Error(data.error || "Could not load movie choices.");
        if (
          !controller.signal.aborted &&
          requestId === requestNumber &&
          version === choicesVersion.current
        ) {
          setChoices(data.choices);
          setChoicesError("");
        }
      } catch (error) {
        if (!controller.signal.aborted)
          setChoicesError(
            error instanceof Error
              ? error.message
              : "Could not load movie choices.",
          );
      }
    }
    void loadChoices();
    const timer = window.setInterval(() => void loadChoices(), 15000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const watcher = watchMovieCollection(
      (items) => {
        setMovies(items);
        setSelected((current) =>
          current
            ? (items.find((movie) => movie.id === current.id) ?? null)
            : null,
        );
        setMoviesError("");
        setMoviesLoading(false);
      },
      (message) => {
        setMoviesError(message);
        setMoviesLoading(false);
      },
    );
    refreshMovies.current = watcher.refresh;
    return () => {
      refreshMovies.current = null;
      watcher.stop();
    };
  }, []);

  const movieIds = movies.map((movie) => movie.id).join(",");
  useEffect(() => {
    const controller = new AbortController();
    const ids = movieIds ? movieIds.split(",") : [];
    const currentIds = new Set(ids);
    for (const id of completedPreviews.current) {
      if (!currentIds.has(id)) completedPreviews.current.delete(id);
    }
    for (const key of completedAvailability.current) {
      if (!currentIds.has(key.slice(key.indexOf(":") + 1))) {
        completedAvailability.current.delete(key);
      }
    }
    setPreviews((current) =>
      Object.fromEntries(
        Object.entries(current).filter(([id]) => currentIds.has(id)),
      ),
    );
    setProviderAvailability((current) => ({
      filmix: Object.fromEntries(
        Object.entries(current.filmix).filter(([id]) => currentIds.has(id)),
      ),
      uaflix: Object.fromEntries(
        Object.entries(current.uaflix).filter(([id]) => currentIds.has(id)),
      ),
      megogo: Object.fromEntries(
        Object.entries(current.megogo).filter(([id]) => currentIds.has(id)),
      ),
    }));
    for (const id of ids) {
      async function loadPreview() {
        let preview: PreviewState;
        try {
          const response = await fetch(`/api/movies/${id}/details`, {
            signal: controller.signal,
            cache: "no-store",
          });
          const data: { details?: TmdbDetails | null; error?: string } =
            await response.json();
          if (!response.ok || data.details === undefined) {
            throw new Error(data.error || "Unable to load movie details.");
          }
          preview = { status: "ready", details: data.details };
        } catch (error) {
          if (controller.signal.aborted) return;
          preview = {
            status: "unavailable",
            message:
              error instanceof Error
                ? error.message
                : "Unable to load movie details.",
          };
        }
        if (!controller.signal.aborted) {
          completedPreviews.current.add(id);
          setPreviews((current) => ({ ...current, [id]: preview }));
        }
      }
      if (!completedPreviews.current.has(id)) void loadPreview();
      for (const provider of availabilityProviders) {
        const requestId = `${provider.id}:${id}`;
        if (completedAvailability.current.has(requestId)) continue;
        async function loadAvailability() {
          let availability: StreamingAvailability;
          try {
            const response = await fetch(`/api/movies/${id}/${provider.id}`, {
              signal: controller.signal,
              cache: "no-store",
            });
            const data: {
              availability?: StreamingAvailability;
              error?: string;
            } = await response.json();
            if (!response.ok || !data.availability) {
              throw new Error(
                data.error || `Unable to check ${provider.name} availability.`,
              );
            }
            availability = data.availability;
          } catch (error) {
            if (controller.signal.aborted) return;
            availability = {
              status: "unavailable",
              message:
                error instanceof Error
                  ? error.message
                  : `Unable to check ${provider.name} availability.`,
            };
          }
          if (!controller.signal.aborted) {
            completedAvailability.current.add(requestId);
            setProviderAvailability((current) => ({
              ...current,
              [provider.id]: { ...current[provider.id], [id]: availability },
            }));
          }
        }
        void loadAvailability();
      }
    }
    return () => controller.abort();
  }, [movieIds]);

  function genresFor(movie: Movie) {
    const preview = previews[movie.id];
    return preview?.status === "ready" ? (preview.details?.genres ?? []) : [];
  }

  function sourcesFor(movie: Movie) {
    const preview = previews[movie.id];
    return [
      ...(preview?.status === "ready" &&
      preview.details?.netflixAvailable === true
        ? ["Netflix"]
        : []),
      ...availabilityProviders
        .filter(
          (provider) =>
            providerAvailability[provider.id][movie.id]?.status === "available",
        )
        .map((provider) => provider.name),
    ];
  }

  const genres = [...new Set(movies.flatMap(genresFor))].sort((a, b) =>
    a.localeCompare(b),
  );
  const filters = {
    search,
    watched: filter,
    genres: selectedGenres,
    mediaType,
    availableOnly,
    sources: selectedSources,
  };
  const filteredMovies = movies.filter((movie) =>
    matchesMovieFilters(movie, filters, genresFor(movie), sourcesFor(movie)),
  );
  const availabilityLoading =
    (availableOnly || selectedSources.length > 0) &&
    movies.some(
      (movie) =>
        matchesMovieFilters(
          movie,
          { ...filters, availableOnly: false, sources: [] },
          genresFor(movie),
        ) &&
        !matchesMovieFilters(
          movie,
          filters,
          genresFor(movie),
          sourcesFor(movie),
        ) &&
        ((!previews[movie.id] &&
          (selectedSources.length === 0 ||
            selectedSources.includes("Netflix"))) ||
          availabilityProviders.some(
            (provider) =>
              (selectedSources.length === 0 ||
                selectedSources.includes(provider.name)) &&
              !providerAvailability[provider.id][movie.id],
          )),
    );
  const genresLoading = movies.some((movie) => !previews[movie.id]);
  const genresUnavailable = movies.some((movie) => {
    const preview = previews[movie.id];
    return (
      preview?.status === "unavailable" ||
      (preview?.status === "ready" && preview.details === null)
    );
  });

  async function uploadFiles(files: FileList | File[]) {
    if (!files.length || uploading) return;
    setUploading(true);
    setUploadError("");
    setUploadResults([]);
    try {
      const results: UploadResult[] = [];
      for (const file of Array.from(files)) {
        try {
          const response = await fetch("/api/upload", {
            method: "POST",
            headers: { "Content-Type": file.type },
            body: file,
          });
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || "Upload failed.");
          const completed = await fetch("/api/upload/complete", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ screenshotId: data.screenshotId }),
          });
          const result = await completed.json();
          if (!completed.ok)
            throw new Error(result.error || "Image processing failed.");
          results.push({ ...result, name: file.name });
        } catch (error) {
          results.push({
            name: file.name,
            status: "failed",
            error: error instanceof Error ? error.message : "Upload failed.",
          });
        }
      }
      setUploadResults(results);
      const newChoices = results.flatMap((result) => result.choices ?? []);
      if (newChoices.length) {
        choicesVersion.current++;
        setChoices((current) => [...current, ...newChoices]);
      }
      if (results.some((result) => result.status === "added")) {
        refreshMovies.current?.();
      }
    } catch (error) {
      setUploadError(
        error instanceof Error
          ? error.message
          : "Upload failed. Please try again.",
      );
    } finally {
      setUploading(false);
    }
  }

  async function chooseMovie(choiceId: string, tmdbId: number) {
    setChoosing(choiceId);
    setChoicesError("");
    try {
      const response = await fetch("/api/movie-choices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ choiceId, tmdbId }),
      });
      const data: { status?: string; title?: string; error?: string } =
        await response.json();
      if (
        !response.ok ||
        !data.title ||
        !["added", "existing"].includes(data.status ?? "")
      )
        throw new Error(data.error || "Could not save movie choice.");
      choicesVersion.current++;
      setChoices((current) =>
        current.filter((choice) => choice.id !== choiceId),
      );
      setAddedByName(
        data.status === "added"
          ? `${data.title} added.`
          : `${data.title} is already on the shelf.`,
      );
      refreshMovies.current?.();
    } catch (error) {
      setChoicesError(
        error instanceof Error ? error.message : "Could not save movie choice.",
      );
    } finally {
      setChoosing("");
    }
  }

  async function patchMovie(id: string, patch: Pick<Movie, "watched">) {
    try {
      const response = await fetch(`/api/movies/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Could not update watched status.");
      }
      if (data.movie) {
        setMoviesError("");
        setMovies((current) =>
          current.map((movie) =>
            movie.id === id ? { ...movie, ...data.movie } : movie,
          ),
        );
        setSelected((current) =>
          current?.id === id ? { ...current, ...data.movie } : current,
        );
        refreshMovies.current?.();
      }
    } catch (error) {
      setMoviesError(
        error instanceof Error
          ? error.message
          : "Could not update watched status.",
      );
    }
  }

  async function deleteMovie(id: string) {
    const response = await fetch(`/api/movies/${id}`, { method: "DELETE" });
    if (!response.ok)
      throw new Error("Could not delete the movie. Please try again.");
    setMovies((current) => current.filter((movie) => movie.id !== id));
    setSelected(null);
    refreshMovies.current?.();
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <button
          type="button"
          className="brand"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        >
          <span className="brand-mark">
            <Image src="/icon-rect.png" alt="" width={34} height={34} />
          </span>
          <span>Movie Shelf</span>
        </button>
        <ThemeToggle />
        {authEnabled && (
          <form action={logOut}>
            <button type="submit" className="sign-out-button">
              Sign out
            </button>
          </form>
        )}
      </header>

      <main>
        <input
          ref={fileInput}
          className="file-input"
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          multiple
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            void uploadFiles(files);
          }}
        />
        <div className="entry-inputs">
          <button
            type="button"
            className={`upload-zone ${dragging ? "dragging" : ""}`}
            disabled={uploading}
            onDragEnter={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              void uploadFiles(event.dataTransfer.files);
            }}
            onClick={() => fileInput.current?.click()}
          >
            <div className="upload-icon">
              {uploading ? <span className="spinner" /> : <Upload size={21} />}
            </div>
            <div>
              <strong>
                {uploading
                  ? "Analyzing screenshots..."
                  : "Drop screenshots here"}
              </strong>
              <p>or tap to browse · JPG, PNG, WEBP, GIF · up to 20 MB</p>
            </div>
          </button>
          <TitleSearch
            onAdded={(movie) => {
              setMovies((current) => [
                movie,
                ...current.filter((item) => item.id !== movie.id),
              ]);
              refreshMovies.current?.();
              setAddedByName(
                `${movie.title} added. Clear search and filters if it is not visible.`,
              );
            }}
          />
        </div>
        {addedByName && <output className="entry-notice">{addedByName}</output>}
        {(uploadError || uploadResults.length > 0) && (
          <output className="upload-results" aria-live="polite">
            {uploadError && (
              <p className="upload-result-error">{uploadError}</p>
            )}
            {uploadResults.map((result, index) => (
              <p
                key={`${result.name}-${index}`}
                className={
                  result.status === "failed" ? "upload-result-error" : undefined
                }
              >
                <strong>{result.name}:</strong>{" "}
                {result.status === "added" ||
                result.status === "existing" ||
                result.status === "choose"
                  ? `${[
                      movieImportMessage(
                        result.titles ?? [],
                        result.existing ?? [],
                        result.rejected ?? [],
                      ),
                      result.choices?.length
                        ? "Choose the matching title below"
                        : "",
                      search ||
                      selectedGenres.length > 0 ||
                      selectedSources.length > 0 ||
                      mediaType ||
                      availableOnly ||
                      filter === "watched"
                        ? "Clear search and filters if items are not visible"
                        : "",
                    ]
                      .filter(Boolean)
                      .join(". ")}.`
                  : result.status === "other"
                    ? "No movie or TV show was recognized."
                    : result.error || "Processing failed. Please try again."}
              </p>
            ))}
          </output>
        )}
        {(choices.length > 0 || choicesError) && (
          <section aria-label="Choose matching movies">
            {choicesError && <p role="alert">{choicesError}</p>}
            {choices.map((choice) => (
              <div key={choice.id} className="title-entry">
                <strong>Choose the matching title for: {choice.title}</strong>
                <ul className="title-search-results">
                  {choice.candidates.map((candidate) => (
                    <li key={`${candidate.mediaType}-${candidate.tmdbId}`}>
                      <button
                        type="button"
                        className="title-search-result"
                        disabled={Boolean(choosing)}
                        onClick={() =>
                          void chooseMovie(choice.id, candidate.tmdbId)
                        }
                      >
                        {candidate.posterUrl ? (
                          <Image
                            src={candidate.posterUrl}
                            alt=""
                            width={50}
                            height={75}
                          />
                        ) : (
                          <Film size={28} aria-hidden="true" />
                        )}
                        <span>
                          <strong>{candidate.title}</strong>
                          <span>
                            {candidate.releaseYear ?? "Year unknown"} ·{" "}
                            {candidate.mediaType === "MOVIE"
                              ? "Movie"
                              : "Series"}
                          </span>
                        </span>
                      </button>
                      <a
                        href={movieChoiceDetailsUrl(candidate)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        View TMDB details
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        )}

        <section className="library">
          <div className="library-heading">
            <h1>Collection</h1>
            <span className="item-count">{filteredMovies.length} items</span>
          </div>

          <div className="toolbar">
            <label className="search-box">
              <Search size={17} />
              <input
                aria-label="Search titles"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search titles"
              />
            </label>
            <div className="tabs" role="tablist" aria-label="Watched status">
              {(["all", "unwatched", "watched"] as const).map((tab) => (
                <button
                  type="button"
                  key={tab}
                  role="tab"
                  aria-selected={filter === tab}
                  className={filter === tab ? "active" : ""}
                  onClick={() => setFilter(tab)}
                >
                  {tab === "all"
                    ? "All"
                    : tab === "watched"
                      ? "Watched"
                      : "Unwatched"}
                </button>
              ))}
            </div>
          </div>

          <div className="collection-filters">
            <MultiSelectFilter
              label="Genre"
              allLabel="All genres"
              options={genres}
              selected={selectedGenres}
              onChange={setSelectedGenres}
              emptyMessage={
                genresLoading ? "Loading genres..." : "No genres available."
              }
            />
            <MultiSelectFilter
              label="Sources"
              allLabel="Any source"
              options={streamingSources}
              selected={selectedSources}
              onChange={setSelectedSources}
            />
            <fieldset className="collection-filter type-filter">
              <legend>Type</legend>
              <div className="type-options">
                {[
                  { value: "", label: "All" },
                  { value: "MOVIE", label: "Movie" },
                  { value: "TV_SHOW", label: "Series" },
                ].map((option) => (
                  <label key={option.value}>
                    <input
                      type="radio"
                      name="media-type"
                      value={option.value}
                      checked={mediaType === option.value}
                      onChange={(event) => setMediaType(event.target.value)}
                    />
                    {option.label}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset className="collection-filter type-filter">
              <legend>Availability</legend>
              <div className="type-options">
                {[
                  { value: "available", label: "Available" },
                  { value: "all", label: "All" },
                ].map((option) => (
                  <label key={option.value}>
                    <input
                      type="radio"
                      name="availability"
                      value={option.value}
                      checked={availableOnly === (option.value === "available")}
                      onChange={(event) =>
                        setAvailableOnly(event.target.value === "available")
                      }
                    />
                    {option.label}
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
          {availabilityLoading && (
            <output className="filter-message">
              Checking streaming availability...
            </output>
          )}
          {genresLoading && (
            <output className="filter-message">
              Loading genres from TMDB...
            </output>
          )}
          {genresUnavailable && (
            <p className="filter-message" role="alert">
              Genres are unavailable for some titles. Those titles are excluded
              when a genre is selected.
            </p>
          )}
          {moviesError && <p role="alert">{moviesError}</p>}
          {availabilityProviders.map(
            (provider) =>
              Object.values(providerAvailability[provider.id]).some(
                (item) => item.status === "unavailable",
              ) && (
                <p key={provider.id} className="filter-message" role="alert">
                  {provider.name} availability could not be checked for some
                  titles. Their missing badges do not mean they are unavailable.
                  {(availableOnly || selectedSources.length > 0) &&
                    " Select All under Availability and clear Sources to include unchecked titles."}
                </p>
              ),
          )}

          {moviesLoading ? (
            <output className="filter-message">Loading your vault...</output>
          ) : !moviesError && filteredMovies.length === 0 ? (
            <div className="empty-state">
              <Archive size={30} />
              <h2>
                {movies.length === 0
                  ? "Your vault is ready"
                  : availabilityLoading
                    ? "Checking availability..."
                    : selectedGenres.length > 0 && genresLoading
                      ? "Loading matching titles..."
                      : "No matching titles"}
              </h2>
              <p>
                {movies.length === 0
                  ? "Upload a movie or TV screenshot to start your collection."
                  : "Try changing the search or filters."}
              </p>
            </div>
          ) : (
            <div className="movie-grid">
              {filteredMovies.map((movie) => {
                const preview = previews[movie.id];
                const mainGenre = genresFor(movie)[0];
                const rating =
                  preview?.status === "ready" ? preview.details?.rating : null;
                return (
                  <div className="movie-card" key={movie.id}>
                    <button
                      type="button"
                      className="card-open"
                      onClick={() => setSelected(movie)}
                    >
                      <MoviePoster
                        key={`${movie.id}-${movie.title}-${movie.releaseYear}-${movie.mediaType}`}
                        movie={movie}
                        preview={preview}
                        filmix={providerAvailability.filmix[movie.id]}
                        uaflix={providerAvailability.uaflix[movie.id]}
                        megogo={providerAvailability.megogo[movie.id]}
                      />
                      <div className="card-body">
                        <div className="card-title-row">
                          <h2>{movie.title}</h2>
                          {movie.releaseYear && (
                            <span>{movie.releaseYear}</span>
                          )}
                        </div>
                        <div className="card-meta">
                          <span>
                            {movie.mediaType === "MOVIE"
                              ? "Movie"
                              : "TV series"}
                          </span>
                          {rating != null && (
                            <span
                              className="card-rating"
                              title={`TMDB rating ${rating.toFixed(1)} out of 10`}
                            >
                              <Star size={13} aria-hidden="true" />
                              <span className="sr-only">TMDB rating: </span>
                              {rating.toFixed(1)}
                              <span className="sr-only"> out of 10</span>
                            </span>
                          )}
                        </div>
                        {mainGenre && (
                          <div className="genre-list">
                            <span>{mainGenre}</span>
                          </div>
                        )}
                      </div>
                    </button>
                    <button
                      type="button"
                      className={`watched-button ${movie.watched ? "checked" : ""}`}
                      aria-label={
                        movie.watched ? "Mark unwatched" : "Mark watched"
                      }
                      onClick={() =>
                        void patchMovie(movie.id, { watched: !movie.watched })
                      }
                    >
                      {movie.watched && <Check size={14} />}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      <footer className="credits">
        <a href="https://www.themoviedb.org" target="_blank" rel="noreferrer">
          <Image
            src="https://www.themoviedb.org/assets/v4/logos/v2/blue_long_2-9665a76b1ae401a510ec1e0ca40ddcb3b0cfe45f1d51b77a308fea0845885648.svg"
            alt="TMDB"
            width={110}
            height={8}
            unoptimized
          />
        </a>
        <p>
          This product uses the TMDB API but is not endorsed or certified by
          TMDB.
          <br />
          Netflix availability in Ukraine (UA) by{" "}
          <a
            href="https://www.justwatch.com/ua"
            target="_blank"
            rel="noreferrer"
          >
            JustWatch
          </a>
          .
        </p>
      </footer>

      {selected && (
        <DetailModal
          key={selected.id}
          movie={selected}
          filmix={providerAvailability.filmix[selected.id]}
          uaflix={providerAvailability.uaflix[selected.id]}
          megogo={providerAvailability.megogo[selected.id]}
          onClose={() => setSelected(null)}
          onDelete={() => deleteMovie(selected.id)}
        />
      )}
    </div>
  );
}

function MultiSelectFilter({
  label,
  allLabel,
  options,
  selected,
  onChange,
  emptyMessage,
}: {
  label: string;
  allLabel: string;
  options: readonly string[];
  selected: string[];
  onChange: (values: string[]) => void;
  emptyMessage?: string;
}) {
  const disclosure = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    function closeOutside(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !disclosure.current?.contains(event.target)
      ) {
        if (disclosure.current) disclosure.current.open = false;
      }
    }
    function closeOnEscape(event: KeyboardEvent) {
      const details = disclosure.current;
      if (event.key === "Escape" && details?.open) {
        event.preventDefault();
        details.open = false;
        details.querySelector("summary")?.focus();
      }
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, []);

  const selection = selected.length === 0 ? allLabel : selected.join(", ");
  return (
    <div className="collection-filter">
      <span>{label}</span>
      <details ref={disclosure} className="genre-select">
        <summary aria-label={`${label}: ${selection}`} title={selection}>
          {selection}
          <ChevronDown
            size={16}
            className="filter-chevron"
            aria-hidden="true"
          />
        </summary>
        <div className="genre-menu">
          <button
            type="button"
            className="genre-clear"
            onClick={() => onChange([])}
            disabled={selected.length === 0}
          >
            {allLabel}
          </button>
          {options.map((option) => (
            <label className="genre-option" key={option}>
              <input
                type="checkbox"
                checked={selected.includes(option)}
                onChange={(event) =>
                  onChange(
                    event.target.checked
                      ? [...selected, option]
                      : selected.filter((value) => value !== option),
                  )
                }
              />
              {option}
            </label>
          ))}
          {options.length === 0 && <p>{emptyMessage}</p>}
        </div>
      </details>
    </div>
  );
}

function MoviePoster({
  movie,
  preview,
  filmix,
  uaflix,
  megogo,
}: {
  movie: Movie;
  preview?: PreviewState;
  filmix?: StreamingAvailability;
  uaflix?: StreamingAvailability;
  megogo?: StreamingAvailability;
}) {
  const [failed, setFailed] = useState(false);
  const details = preview?.status === "ready" ? preview.details : null;

  return (
    <div className="poster">
      {details?.posterUrl && !failed ? (
        <Image
          src={details.posterUrl}
          alt={`${movie.title} cover`}
          width={500}
          height={750}
          onError={() => setFailed(true)}
        />
      ) : (
        <div className="poster-placeholder">
          {!preview ? (
            <span className="spinner" />
          ) : (
            <>
              <Film size={28} aria-hidden="true" />
              <span>
                {failed
                  ? "Cover image could not be loaded."
                  : preview.status === "unavailable"
                    ? preview.message
                    : "No matching cover found."}
              </span>
            </>
          )}
        </div>
      )}
      <StreamingBadges
        netflixWatchUrl={
          details?.netflixAvailable ? `${details.url}/watch?locale=UA` : null
        }
        filmixUrl={filmix?.status === "available" ? filmix.url : null}
        uaflixUrl={uaflix?.status === "available" ? uaflix.url : null}
        megogoUrl={megogo?.status === "available" ? megogo.url : null}
      />
    </div>
  );
}

function DetailModal({
  movie,
  filmix,
  uaflix,
  megogo,
  onClose,
  onDelete,
}: {
  movie: Movie;
  filmix?: StreamingAvailability;
  uaflix?: StreamingAvailability;
  megogo?: StreamingAvailability;
  onClose: () => void;
  onDelete: () => Promise<void>;
}) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const [netflixWatchUrl, setNetflixWatchUrl] = useState<string | null>(null);

  async function handleDelete() {
    setDeleting(true);
    setError("");
    try {
      await onDelete();
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not delete the movie.",
      );
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`${movie.title} details`}
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="detail-modal">
        <button
          type="button"
          className="modal-close"
          onClick={onClose}
          aria-label="Close"
        >
          <X size={20} />
        </button>
        <MovieCarousel
          key={`${movie.id}-${movie.title}-${movie.releaseYear}-${movie.mediaType}`}
          id={movie.id}
          title={movie.title}
          netflixWatchUrl={netflixWatchUrl}
          filmixUrl={filmix?.status === "available" ? filmix.url : null}
          uaflixUrl={uaflix?.status === "available" ? uaflix.url : null}
          megogoUrl={megogo?.status === "available" ? megogo.url : null}
        />
        <div className="modal-content">
          {megogo?.status === "unavailable" && (
            <p className="filter-message" role="alert">
              {megogo.message}
            </p>
          )}
          {uaflix?.status === "unavailable" && (
            <p className="filter-message" role="alert">
              {uaflix.message}
            </p>
          )}
          {filmix?.status === "unavailable" && (
            <p className="filter-message" role="alert">
              {filmix.message}
            </p>
          )}
          <MovieInfo
            id={movie.id}
            onNetflixWatchUrlChange={setNetflixWatchUrl}
          />
          {error && <p role="alert">{error}</p>}
          <div className="modal-actions">
            <button
              type="button"
              className="delete-button"
              onClick={() => void handleDelete()}
              disabled={deleting}
            >
              <Trash2 size={17} />{" "}
              {deleting ? "Deleting..." : "Delete from vault"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
