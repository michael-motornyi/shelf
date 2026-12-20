"use client";

import {
  ChevronDown,
  Eye,
  EyeOff,
  Film,
  Play,
  Radio,
  Search,
  Star,
  Trash2,
  X,
} from "lucide-react";
import Image from "next/image";
import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { watchMovieCollection } from "@/lib/movie-collection-refresh";
import { type Movie, matchesMovieFilters } from "@/lib/movie-filters";
import { findNetflixTitleUrl, netflixSearchUrl } from "@/lib/netflix-link";
import type { StreamingAvailability } from "@/lib/streaming-availability";
import type { TmdbDetails } from "@/lib/tmdb";
import { logOut } from "../auth-actions";
import { CastPhoto } from "../movie-info";
import { StreamingBadges } from "../streaming-badges";
import {
  type CatalogInfo,
  type CatalogState,
  catalogDetails,
  emptyCatalogInfo,
  ensureCatalogEntry,
  sortTvMovies,
  type TvSort,
} from "./tv-catalog";
import { tvMovieId, tvMoviePath } from "./tv-navigation";

type MoviesState =
  | { status: "loading" }
  | { status: "ready"; movies: Movie[] }
  | { status: "unavailable"; message: string };

type DetailsState =
  | { status: "loading" }
  | { status: "ready"; details: TmdbDetails | null }
  | { status: "unavailable"; message: string };

type PosterState =
  | { status: "loading" }
  | { status: "ready"; url: string | null }
  | { status: "unavailable" };

function updateCatalog(
  setCatalog: Dispatch<SetStateAction<CatalogState>>,
  id: string,
  update: Partial<CatalogInfo>,
) {
  setCatalog((current) => ({
    ...current,
    [id]: { ...(current[id] ?? emptyCatalogInfo()), ...update },
  }));
}

const filters = [
  { value: "unwatched", label: "Unwatched", icon: EyeOff },
  { value: "watched", label: "Watched", icon: Eye },
  { value: "all", label: "All titles", icon: Film },
] as const;

type MovieFilter = (typeof filters)[number]["value"];

const sortOptions: { value: TvSort; label: string }[] = [
  { value: "recent", label: "Last added" },
  { value: "rating", label: "Rating" },
  { value: "name", label: "Name" },
  { value: "year", label: "Year" },
];

export default function TvInterface({
  authEnabled,
  initialMovieId,
  collectionPath = "/tv",
}: {
  authEnabled: boolean;
  initialMovieId?: string;
  collectionPath?: string;
}) {
  const [moviesState, setMoviesState] = useState<MoviesState>({
    status: "loading",
  });
  const [filter, setFilter] = useState<MovieFilter>("unwatched");
  const [filterOpen, setFilterOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedGenres, setSelectedGenres] = useState<string[]>([]);
  const [mediaType, setMediaType] = useState("");
  const [availableOnly, setAvailableOnly] = useState(false);
  const [sort, setSort] = useState<TvSort>("recent");
  const [routeMovieId, setRouteMovieId] = useState<string | null>(
    initialMovieId ?? null,
  );
  const [catalog, setCatalog] = useState<CatalogState>({});
  const [detailsState, setDetailsState] = useState<DetailsState>({
    status: "loading",
  });
  const [trailerPlaying, setTrailerPlaying] = useState(false);
  const [filmix, setFilmix] = useState<StreamingAvailability | undefined>();
  const [uaflix, setUaflix] = useState<StreamingAvailability | undefined>();
  const [megogo, setMegogo] = useState<StreamingAvailability | undefined>();
  const [actionError, setActionError] = useState("");
  const [refreshError, setRefreshError] = useState("");
  const [netflixLink, setNetflixLink] = useState<{
    url: string;
    search: boolean;
    error: boolean;
  } | null>(null);
  const [updatingWatched, setUpdatingWatched] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const detailPage = useRef<HTMLElement>(null);
  const detailContent = useRef<HTMLDivElement>(null);
  const initialDetailFocusPending = useRef(false);
  const detailsReadyForFocus = useRef<string | null>(null);
  const lastViewedMovieId = useRef<string | null>(null);
  const trailerStopButton = useRef<HTMLButtonElement>(null);
  const trailerPlayButton = useRef<HTMLButtonElement>(null);
  const watchedButton = useRef<HTMLButtonElement>(null);
  const restoreWatchedFocus = useRef(false);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const cancelDeleteButton = useRef<HTMLButtonElement>(null);
  const deleteDialog = useRef<HTMLDivElement>(null);
  const deleteConfirmationWasOpen = useRef(false);
  const searchButton = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const genreDetails = useRef<HTMLDetailsElement>(null);
  const typeDetails = useRef<HTMLDetailsElement>(null);
  const sortDetails = useRef<HTMLDetailsElement>(null);
  const filterToggle = useRef<HTMLButtonElement>(null);
  const catalogRequests = useRef(new Set<string>());
  const completedSourceChecks = useRef(new Set<string>());
  const refreshMovies = useRef<(() => void) | null>(null);

  const movies = moviesState.status === "ready" ? moviesState.movies : [];
  const selected = movies.find((movie) => movie.id === routeMovieId) ?? null;
  const moviesRef = useRef(movies);
  moviesRef.current = movies;
  const movieIds = movies.map((movie) => movie.id).join(",");
  const genres = useMemo(
    () =>
      [
        ...new Set(movies.flatMap((movie) => catalog[movie.id]?.genres ?? [])),
      ].sort((a, b) => a.localeCompare(b)),
    [catalog, movies],
  );
  const matchingMovies = useMemo(() => {
    const filters = {
      search,
      watched: filter,
      genres: selectedGenres,
      mediaType,
      availableOnly: false,
      sources: [],
    };
    return movies.filter((movie) =>
      matchesMovieFilters(movie, filters, catalog[movie.id]?.genres ?? []),
    );
  }, [catalog, filter, mediaType, movies, search, selectedGenres]);
  const visibleMovies = useMemo(
    () =>
      sortTvMovies(
        availableOnly
          ? matchingMovies.filter((movie) =>
              [
                catalog[movie.id]?.netflix,
                catalog[movie.id]?.filmix,
                catalog[movie.id]?.uaflix,
                catalog[movie.id]?.megogo,
              ].some((source) => source?.status === "available"),
            )
          : matchingMovies,
        catalog,
        sort,
      ),
    [availableOnly, catalog, matchingMovies, sort],
  );
  const genreLoading = movies.some(
    (movie) =>
      !catalog[movie.id] || catalog[movie.id].genreStatus === "loading",
  );
  const genreUnavailable = movies.some(
    (movie) => catalog[movie.id]?.genreStatus === "unavailable",
  );
  const availabilityLoading =
    availableOnly &&
    matchingMovies.some((movie) =>
      [
        catalog[movie.id]?.netflix,
        catalog[movie.id]?.filmix,
        catalog[movie.id]?.uaflix,
        catalog[movie.id]?.megogo,
      ].some((source) => source?.status === "loading"),
    );
  const availabilityErrors = availableOnly
    ? [
        ...new Set(
          matchingMovies.flatMap((movie) =>
            [
              catalog[movie.id]?.netflix,
              catalog[movie.id]?.filmix,
              catalog[movie.id]?.uaflix,
              catalog[movie.id]?.megogo,
            ].flatMap((source) =>
              source?.status === "unavailable" ? [source.message] : [],
            ),
          ),
        ),
      ]
    : [];

  useEffect(() => {
    function closeFiltersOutside(event: Event) {
      if (!(event.target instanceof Node)) return;
      for (const details of [
        genreDetails.current,
        typeDetails.current,
        sortDetails.current,
      ]) {
        if (details?.open && !details.contains(event.target)) {
          details.open = false;
        }
      }
    }

    document.addEventListener("pointerdown", closeFiltersOutside);
    document.addEventListener("focusin", closeFiltersOutside);
    return () => {
      document.removeEventListener("pointerdown", closeFiltersOutside);
      document.removeEventListener("focusin", closeFiltersOutside);
    };
  }, []);

  useEffect(() => {
    const watcher = watchMovieCollection(
      (items) => {
        setMoviesState({ status: "ready", movies: items });
        setRefreshError("");
      },
      (message) => {
        setMoviesState((state) =>
          state.status === "ready" ? state : { status: "unavailable", message },
        );
        setRefreshError(message);
      },
    );
    refreshMovies.current = watcher.refresh;
    return () => {
      refreshMovies.current = null;
      watcher.stop();
    };
  }, []);

  useEffect(() => {
    function syncLocation() {
      setRouteMovieId(tvMovieId(window.location.pathname));
      setTrailerPlaying(false);
      setFilterOpen(false);
    }
    syncLocation();
    window.addEventListener("popstate", syncLocation);
    return () => window.removeEventListener("popstate", syncLocation);
  }, []);

  function openMovie(movie: Movie) {
    lastViewedMovieId.current = movie.id;
    setFilterOpen(false);
    window.history.pushState(
      { shelfTvDetails: true },
      "",
      tvMoviePath(movie.id),
    );
    setRouteMovieId(movie.id);
  }

  const closeMovie = useCallback(() => {
    if (window.history.state?.shelfTvDetails === true) {
      window.history.back();
    } else {
      window.history.replaceState(null, "", collectionPath);
      setRouteMovieId(null);
      setTrailerPlaying(false);
    }
  }, [collectionPath]);

  useEffect(() => {
    if (
      routeMovieId ||
      moviesState.status !== "ready" ||
      !lastViewedMovieId.current
    )
      return;
    const id = lastViewedMovieId.current;
    requestAnimationFrame(() => {
      const card = Array.from(
        root.current?.querySelectorAll<HTMLElement>("[data-tv-movie-id]") ?? [],
      ).find((element) => element.dataset.tvMovieId === id);
      (
        card ??
        root.current?.querySelector<HTMLElement>(".tv-filter-button.active")
      )?.focus();
    });
  }, [routeMovieId, moviesState.status]);

  useEffect(() => {
    const currentIds = new Set(movieIds.split(","));
    const pending = moviesRef.current.filter((movie) => {
      const requestId = `details:${movie.id}`;
      return (
        currentIds.has(movie.id) && !catalogRequests.current.has(requestId)
      );
    });
    if (pending.length === 0) return;
    const controller = new AbortController();

    async function loadDetails(movie: Movie) {
      try {
        const response = await fetch(`/api/movies/${movie.id}/details`, {
          signal: controller.signal,
          cache: "no-store",
        });
        const data: { details?: TmdbDetails | null; error?: string } =
          await response.json();
        if (!response.ok || data.details === undefined) {
          throw new Error(data.error || "Could not load title genres.");
        }
        updateCatalog(setCatalog, movie.id, catalogDetails(data.details));
      } catch (error) {
        if (!controller.signal.aborted) {
          const message =
            error instanceof Error
              ? error.message
              : "Could not load title genres.";
          updateCatalog(setCatalog, movie.id, {
            genreStatus: "unavailable",
            netflix: { status: "unavailable", message },
          });
        }
      }
    }

    for (const movie of pending) {
      catalogRequests.current.add(`details:${movie.id}`);
      setCatalog((current) => ensureCatalogEntry(current, movie.id));
      void loadDetails(movie);
    }
    return () => {
      controller.abort();
      for (const movie of pending) {
        catalogRequests.current.delete(`details:${movie.id}`);
      }
    };
  }, [movieIds]);

  useEffect(() => {
    if (!availableOnly) return;
    const currentIds = new Set(movieIds.split(","));
    const pending = moviesRef.current.filter((movie) => {
      return (
        currentIds.has(movie.id) &&
        (["filmix", "uaflix", "megogo"] as const).some((provider) => {
          const requestId = `${provider}:${movie.id}`;
          return (
            !completedSourceChecks.current.has(requestId) &&
            !catalogRequests.current.has(requestId)
          );
        })
      );
    });
    if (pending.length === 0) return;
    const controller = new AbortController();

    async function loadSource(
      movie: Movie,
      provider: "filmix" | "uaflix" | "megogo",
      requestId: string,
    ) {
      let check: CatalogInfo["filmix"];
      try {
        const response = await fetch(`/api/movies/${movie.id}/${provider}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        const data: {
          availability?: StreamingAvailability;
          error?: string;
        } = await response.json();
        if (!response.ok || !data.availability) {
          throw new Error(data.error || `Could not check ${provider}.`);
        }
        check =
          data.availability.status === "unavailable"
            ? data.availability
            : { status: data.availability.status };
      } catch (error) {
        if (controller.signal.aborted) return;
        check = {
          status: "unavailable",
          message:
            error instanceof Error
              ? error.message
              : `Could not check ${provider}.`,
        };
      }
      if (controller.signal.aborted) return;
      completedSourceChecks.current.add(requestId);
      catalogRequests.current.delete(requestId);
      updateCatalog(setCatalog, movie.id, { [provider]: check });
    }

    for (const movie of pending) {
      for (const provider of ["filmix", "uaflix", "megogo"] as const) {
        const requestId = `${provider}:${movie.id}`;
        if (
          completedSourceChecks.current.has(requestId) ||
          catalogRequests.current.has(requestId)
        ) {
          continue;
        }
        catalogRequests.current.add(requestId);
        void loadSource(movie, provider, requestId);
      }
    }
    return () => {
      controller.abort();
      for (const movie of pending) {
        for (const provider of ["filmix", "uaflix", "megogo"] as const) {
          catalogRequests.current.delete(`${provider}:${movie.id}`);
        }
      }
    };
  }, [availableOnly, movieIds]);

  useEffect(() => {
    if (
      !routeMovieId &&
      moviesState.status === "ready" &&
      document.activeElement === document.body
    ) {
      root.current
        ?.querySelector<HTMLElement>(".tv-filter-button.active")
        ?.focus();
    }
  }, [moviesState.status, routeMovieId]);

  const selectedId = selected?.id;
  useEffect(() => {
    if (!routeMovieId || selected || moviesState.status === "loading") return;
    requestAnimationFrame(() => {
      detailPage.current
        ?.querySelector<HTMLElement>("[data-tv-initial-focus]")
        ?.focus();
    });
  }, [routeMovieId, selected, moviesState.status]);

  useEffect(() => {
    setConfirmingDelete(false);
    if (!selectedId) return;
    const movieId = selectedId;

    initialDetailFocusPending.current = true;
    detailsReadyForFocus.current = null;
    if (detailPage.current) detailPage.current.scrollTop = 0;
    if (detailContent.current) detailContent.current.scrollTop = 0;
    setDetailsState({ status: "loading" });
    setTrailerPlaying(false);
    setFilmix(undefined);
    setUaflix(undefined);
    setMegogo(undefined);
    setActionError("");
    const controller = new AbortController();

    async function loadDetails() {
      try {
        const response = await fetch(`/api/movies/${selectedId}/details`, {
          signal: controller.signal,
          cache: "no-store",
        });
        const data: {
          details?: TmdbDetails | null;
          error?: string;
        } = await response.json();
        if (!response.ok || data.details === undefined) {
          throw new Error(data.error || "Could not load title details.");
        }
        if (controller.signal.aborted) return;
        detailsReadyForFocus.current = movieId;
        setDetailsState({ status: "ready", details: data.details });
      } catch (error) {
        if (!controller.signal.aborted) {
          detailsReadyForFocus.current = movieId;
          setDetailsState({
            status: "unavailable",
            message:
              error instanceof Error
                ? error.message
                : "Could not load title details.",
          });
        }
      }
    }

    async function loadAvailability(
      provider: "filmix" | "uaflix" | "megogo",
      setAvailability: (availability: StreamingAvailability) => void,
    ) {
      try {
        const response = await fetch(`/api/movies/${selectedId}/${provider}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        const data: {
          availability?: StreamingAvailability;
          error?: string;
        } = await response.json();
        if (!response.ok || !data.availability) {
          throw new Error(data.error || `Could not check ${provider}.`);
        }
        setAvailability(data.availability);
      } catch (error) {
        if (!controller.signal.aborted) {
          setAvailability({
            status: "unavailable",
            message:
              error instanceof Error
                ? error.message
                : `Could not check ${provider}.`,
          });
        }
      }
    }

    void loadDetails();
    void loadAvailability("filmix", setFilmix);
    void loadAvailability("uaflix", setUaflix);
    void loadAvailability("megogo", setMegogo);

    requestAnimationFrame(() => {
      if (initialDetailFocusPending.current) {
        watchedButton.current?.focus({ preventScroll: true });
      }
    });

    return () => controller.abort();
  }, [selectedId]);

  useEffect(() => {
    if (confirmingDelete && !deleting) {
      cancelDeleteButton.current?.focus();
    } else if (!confirmingDelete && deleteConfirmationWasOpen.current) {
      deleteButton.current?.focus();
    }
    deleteConfirmationWasOpen.current = confirmingDelete;
  }, [confirmingDelete, deleting]);

  useEffect(() => {
    if (!updatingWatched && restoreWatchedFocus.current) {
      if (document.activeElement === document.body)
        watchedButton.current?.focus();
      restoreWatchedFocus.current = false;
    }
  }, [updatingWatched]);

  useEffect(() => {
    if (
      !selectedId ||
      detailsReadyForFocus.current !== selectedId ||
      !initialDetailFocusPending.current ||
      detailsState.status === "loading"
    )
      return;
    initialDetailFocusPending.current = false;
    (trailerPlayButton.current ?? watchedButton.current)?.focus({
      preventScroll: true,
    });
  }, [selectedId, detailsState.status]);

  useEffect(() => {
    setNetflixLink(null);
    if (
      !selectedId ||
      detailsState.status !== "ready" ||
      !detailsState.details?.netflixAvailable
    ) {
      return;
    }
    const { url, title } = detailsState.details;
    const controller = new AbortController();
    void findNetflixTitleUrl(url, controller.signal)
      .then((link) => {
        if (!controller.signal.aborted) {
          setNetflixLink({
            url: link ?? netflixSearchUrl(title),
            search: !link,
            error: false,
          });
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          console.error("Netflix title lookup failed:", error);
          setNetflixLink({
            url: netflixSearchUrl(title),
            search: true,
            error: true,
          });
        }
      });
    return () => controller.abort();
  }, [selectedId, detailsState]);

  async function toggleWatched() {
    if (!selected || updatingWatched || deleting) return;
    restoreWatchedFocus.current =
      document.activeElement === watchedButton.current;
    setUpdatingWatched(true);
    setActionError("");
    try {
      const response = await fetch(`/api/movies/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ watched: !selected.watched }),
      });
      const data: { movie?: Movie; error?: string } = await response.json();
      if (!response.ok || !data.movie) {
        throw new Error(data.error || "Could not update watched status.");
      }
      setMoviesState((state) =>
        state.status === "ready"
          ? {
              status: "ready",
              movies: state.movies.map((movie) =>
                movie.id === selected.id
                  ? { ...movie, watched: data.movie?.watched ?? movie.watched }
                  : movie,
              ),
            }
          : state,
      );
      refreshMovies.current?.();
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "Could not update watched status.",
      );
    } finally {
      setUpdatingWatched(false);
    }
  }

  const cancelDelete = useCallback(() => {
    setConfirmingDelete(false);
    setActionError("");
  }, []);

  async function deleteMovie() {
    if (!selected || deleting || updatingWatched) return;
    setDeleting(true);
    setActionError("");
    try {
      const response = await fetch(`/api/movies/${selected.id}`, {
        method: "DELETE",
      });
      const data: { success?: boolean; error?: string } = await response.json();
      if (!response.ok || data.success !== true) {
        throw new Error(data.error || "Could not delete the title.");
      }
      const deletedId = selected.id;
      setMoviesState((state) =>
        state.status === "ready"
          ? {
              status: "ready",
              movies: state.movies.filter((movie) => movie.id !== deletedId),
            }
          : state,
      );
      closeMovie();
      refreshMovies.current?.();
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : "Could not delete the title.",
      );
    } finally {
      setDeleting(false);
    }
  }

  useEffect(() => {
    function handleRemoteKeys(event: KeyboardEvent) {
      const isBack =
        ["Escape", "BrowserBack", "GoBack"].includes(event.key) ||
        (event.key === "Backspace" && event.target !== searchInput.current);
      if (isBack && trailerPlaying) {
        event.preventDefault();
        setTrailerPlaying(false);
        requestAnimationFrame(() => trailerPlayButton.current?.focus());
        return;
      }

      if (isBack && confirmingDelete) {
        event.preventDefault();
        if (!deleting) cancelDelete();
        return;
      }

      if (confirmingDelete && event.key === "Tab") {
        const buttons = Array.from(
          deleteDialog.current?.querySelectorAll<HTMLButtonElement>(
            "button:not(:disabled)",
          ) ?? [],
        );
        if (buttons.length === 0) {
          event.preventDefault();
        } else if (
          event.shiftKey &&
          (document.activeElement === buttons[0] ||
            !deleteDialog.current?.contains(document.activeElement))
        ) {
          event.preventDefault();
          buttons[buttons.length - 1].focus();
        } else if (
          !event.shiftKey &&
          (document.activeElement === buttons[buttons.length - 1] ||
            !deleteDialog.current?.contains(document.activeElement))
        ) {
          event.preventDefault();
          buttons[0].focus();
        }
        return;
      }

      if (isBack && genreDetails.current?.open) {
        event.preventDefault();
        genreDetails.current.open = false;
        genreDetails.current.querySelector("summary")?.focus();
        return;
      }

      if (isBack && typeDetails.current?.open) {
        event.preventDefault();
        typeDetails.current.open = false;
        typeDetails.current.querySelector("summary")?.focus();
        return;
      }

      if (isBack && sortDetails.current?.open) {
        event.preventDefault();
        sortDetails.current.open = false;
        sortDetails.current.querySelector("summary")?.focus();
        return;
      }

      if (
        isBack &&
        searchOpen &&
        !routeMovieId &&
        (event.target === searchInput.current || !filterOpen)
      ) {
        event.preventDefault();
        setSearchOpen(false);
        requestAnimationFrame(() => searchButton.current?.focus());
        return;
      }

      if (isBack && filterOpen && !routeMovieId) {
        event.preventDefault();
        setFilterOpen(false);
        filterToggle.current?.focus();
        return;
      }

      if (isBack && routeMovieId) {
        event.preventDefault();
        closeMovie();
        return;
      }

      if (
        !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)
      ) {
        return;
      }

      const target = event.target;
      const isProviderLink =
        target instanceof HTMLElement &&
        target.matches(".tv-details-page .streaming-badges a");
      if (
        !(target instanceof HTMLElement) ||
        (!target.classList.contains("tv-focusable") && !isProviderLink) ||
        (target instanceof HTMLInputElement && target.type === "search") ||
        target instanceof HTMLSelectElement
      ) {
        return;
      }

      const activeMenu = [genreDetails.current, sortDetails.current].find(
        (menu) => menu?.open && menu.contains(target),
      );
      if (
        activeMenu &&
        (event.key === "ArrowDown" || event.key === "ArrowUp")
      ) {
        const options = Array.from(
          activeMenu.querySelectorAll<HTMLElement>(
            ".tv-focusable:not(:disabled)",
          ),
        );
        const index = options.indexOf(target);
        if (index >= 0 && (event.key === "ArrowDown" || index > 0)) {
          event.preventDefault();
          const next = options[index + (event.key === "ArrowDown" ? 1 : -1)];
          if (next) {
            next.focus({ preventScroll: true });
            next.scrollIntoView({ block: "nearest", inline: "nearest" });
          }
          return;
        }
      }

      const scope =
        target.closest(".tv-delete-overlay, .tv-trailer-overlay") ??
        target.closest(".tv-details-page") ??
        root.current;
      if (!scope) return;
      const source = target.getBoundingClientRect();
      const sourceX = source.left + source.width / 2;
      const sourceY = source.top + source.height / 2;
      const direction = {
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
      }[event.key];
      if (!direction) return;

      let nearest: HTMLElement | null = null;
      let nearestScore = Number.POSITIVE_INFINITY;
      for (const candidate of scope.querySelectorAll<HTMLElement>(
        ".tv-focusable:not(:disabled), .tv-details-page .streaming-badges a",
      )) {
        const closedDetails = candidate.closest("details:not([open])");
        if (
          candidate === target ||
          candidate.getAttribute("aria-disabled") === "true" ||
          candidate.getClientRects().length === 0 ||
          getComputedStyle(candidate).visibility !== "visible" ||
          (closedDetails &&
            closedDetails.querySelector(":scope > summary") !== candidate)
        ) {
          continue;
        }
        const rect = candidate.getBoundingClientRect();
        const deltaX = rect.left + rect.width / 2 - sourceX;
        const deltaY = rect.top + rect.height / 2 - sourceY;
        const forward = deltaX * direction[0] + deltaY * direction[1];
        if (forward <= 1) continue;
        const cross = Math.abs(deltaX * direction[1] - deltaY * direction[0]);
        const score = forward + cross * 2;
        if (score < nearestScore) {
          nearest = candidate;
          nearestScore = score;
        }
      }
      if (nearest) {
        event.preventDefault();
        nearest.focus();
        nearest.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    }

    document.addEventListener("keydown", handleRemoteKeys);
    return () => document.removeEventListener("keydown", handleRemoteKeys);
  }, [
    searchOpen,
    filterOpen,
    routeMovieId,
    trailerPlaying,
    confirmingDelete,
    deleting,
    cancelDelete,
    closeMovie,
  ]);

  useEffect(() => {
    if (trailerPlaying) {
      requestAnimationFrame(() => trailerStopButton.current?.focus());
    }
  }, [trailerPlaying]);

  useEffect(() => {
    if (searchOpen) {
      requestAnimationFrame(() => searchInput.current?.focus());
    }
  }, [searchOpen]);

  const showHeaderTitle = !filterOpen && !searchOpen;

  return (
    <div
      ref={root}
      className={`tv-app ${!routeMovieId ? "tv-collection" : ""} ${filterOpen && !routeMovieId ? "tv-menu-expanded" : ""}`}
      data-tv-interface
    >
      {!routeMovieId && (
        <>
          <aside className={`tv-sidebar ${filterOpen ? "expanded" : ""}`}>
            <div className="tv-sidebar-heading">
              <button
                ref={filterToggle}
                type="button"
                className="tv-sidebar-toggle tv-focusable"
                aria-label={filterOpen ? "Collapse menu" : "Expand menu"}
                aria-expanded={filterOpen}
                aria-controls="tv-filter-menu"
                onClick={() => setFilterOpen((open) => !open)}
              >
                <Image src="/icon-rect.png" alt="" width={48} height={48} />
              </button>
              <h1 className="tv-brand-title">Movie Shelf</h1>
            </div>
            <nav
              id="tv-filter-menu"
              className="tv-filter"
              aria-label="Filter by watched status"
            >
              {filters.map((item) => {
                const count =
                  item.value === "all"
                    ? movies.length
                    : movies.filter(
                        (movie) => movie.watched === (item.value === "watched"),
                      ).length;
                const Icon = item.icon;
                return (
                  <button
                    key={item.value}
                    type="button"
                    className={`tv-filter-button tv-focusable ${filter === item.value ? "active" : ""}`}
                    aria-label={item.label}
                    aria-pressed={filter === item.value}
                    title={filterOpen ? undefined : item.label}
                    onClick={() => setFilter(item.value)}
                  >
                    <Icon size={22} aria-hidden="true" />
                    <span className="tv-filter-label" aria-hidden={!filterOpen}>
                      {item.label}
                    </span>
                    {moviesState.status === "ready" && (
                      <span
                        className="tv-filter-count"
                        aria-hidden={!filterOpen}
                      >
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </aside>
          <header
            className={`tv-header ${showHeaderTitle ? "" : "title-hidden"}`}
          >
            <div
              className={`tv-current-filter-wrap ${showHeaderTitle ? "" : "is-hidden"}`}
              aria-hidden={!showHeaderTitle}
            >
              <h1 className="tv-current-filter">
                Movie Shelf ·{" "}
                {filters.find((item) => item.value === filter)?.label}
              </h1>
            </div>
            <div className="tv-header-actions">
              <details ref={sortDetails} className="tv-genre-select">
                <summary
                  className="tv-focusable"
                  aria-label={`Sort by: ${sortOptions.find((option) => option.value === sort)?.label}`}
                >
                  <span>
                    Sort:{" "}
                    {sortOptions.find((option) => option.value === sort)?.label}
                  </span>
                  <ChevronDown size={18} aria-hidden="true" />
                </summary>
                <div className="tv-genre-menu">
                  {sortOptions.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className="tv-type-option tv-focusable"
                      aria-pressed={sort === option.value}
                      onClick={() => {
                        setSort(option.value);
                        if (sortDetails.current) {
                          sortDetails.current.open = false;
                          sortDetails.current.querySelector("summary")?.focus();
                        }
                      }}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </details>
              <details ref={typeDetails} className="tv-genre-select">
                <summary
                  className="tv-focusable"
                  aria-label={`Type filter: ${mediaType === "MOVIE" ? "Movie" : mediaType === "TV_SHOW" ? "Series" : "All types"}`}
                >
                  <span>
                    {mediaType === "MOVIE"
                      ? "Movie"
                      : mediaType === "TV_SHOW"
                        ? "Series"
                        : "Type"}
                  </span>
                  <ChevronDown size={18} aria-hidden="true" />
                </summary>
                <div className="tv-genre-menu">
                  {[
                    { value: "", label: "All types" },
                    { value: "MOVIE", label: "Movie" },
                    { value: "TV_SHOW", label: "Series" },
                  ].map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className="tv-type-option tv-focusable"
                      aria-pressed={mediaType === option.value}
                      onClick={() => {
                        setMediaType(option.value);
                        if (typeDetails.current) {
                          typeDetails.current.open = false;
                          typeDetails.current.querySelector("summary")?.focus();
                        }
                      }}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </details>
              <details ref={genreDetails} className="tv-genre-select">
                <summary
                  className="tv-focusable"
                  aria-label={`Genre filters: ${selectedGenres.length > 0 ? selectedGenres.join(", ") : "All genres"}`}
                >
                  <span>
                    {selectedGenres.length > 0
                      ? `Genre (${selectedGenres.length})`
                      : "Genre"}
                  </span>
                  <ChevronDown size={18} aria-hidden="true" />
                </summary>
                <div className="tv-genre-menu">
                  <button
                    type="button"
                    className="tv-genre-clear tv-focusable"
                    disabled={selectedGenres.length === 0}
                    onClick={() => setSelectedGenres([])}
                  >
                    All genres
                  </button>
                  {genres.map((genre) => (
                    <label key={genre} className="tv-genre-option">
                      <input
                        type="checkbox"
                        className="tv-focusable"
                        checked={selectedGenres.includes(genre)}
                        onChange={(event) =>
                          setSelectedGenres((current) =>
                            event.target.checked
                              ? [...current, genre]
                              : current.filter((value) => value !== genre),
                          )
                        }
                      />
                      {genre}
                    </label>
                  ))}
                  {genres.length === 0 && (
                    <p>
                      {genreLoading
                        ? "Loading genres..."
                        : "No genres available."}
                    </p>
                  )}
                </div>
              </details>
              <button
                type="button"
                className={`tv-available-toggle tv-focusable ${availableOnly ? "active" : ""}`}
                role="switch"
                aria-checked={availableOnly}
                aria-label="Show titles available in streaming sources"
                onClick={() => setAvailableOnly((current) => !current)}
              >
                <Radio size={21} aria-hidden="true" />
                <span className="tv-switch-track" aria-hidden="true">
                  <span />
                </span>
              </button>
              <div
                className={`tv-search-control ${searchOpen ? "open" : ""} ${search.trim() ? "active" : ""}`}
              >
                <div
                  id="tv-title-search-panel"
                  className={`tv-search-panel ${searchOpen ? "open" : ""}`}
                  aria-hidden={!searchOpen}
                >
                  <label className="tv-search">
                    <input
                      ref={searchInput}
                      type="search"
                      className="tv-focusable"
                      aria-label="Search titles"
                      placeholder="Search titles"
                      value={search}
                      disabled={!searchOpen}
                      onChange={(event) => setSearch(event.target.value)}
                    />
                  </label>
                </div>
                <button
                  ref={searchButton}
                  type="button"
                  className={`tv-search-button tv-focusable ${search.trim() ? "active" : ""}`}
                  aria-label={
                    searchOpen
                      ? "Hide title search"
                      : search.trim()
                        ? "Search titles (filter active)"
                        : "Search titles"
                  }
                  aria-expanded={searchOpen}
                  aria-controls="tv-title-search-panel"
                  onClick={() => {
                    if (searchOpen) {
                      setSearchOpen(false);
                      requestAnimationFrame(() =>
                        searchButton.current?.focus(),
                      );
                    } else {
                      setSearchOpen(true);
                    }
                  }}
                >
                  <Search size={21} aria-hidden="true" />
                </button>
              </div>
              {authEnabled && (
                <form action={logOut}>
                  <button
                    className="tv-signout-button tv-focusable"
                    type="submit"
                  >
                    Sign out
                  </button>
                </form>
              )}
            </div>
          </header>

          <main className="tv-main">
            {genreLoading && movies.length > 0 && (
              <output className="tv-filter-status">
                {sort === "rating"
                  ? "Loading ratings and genres..."
                  : "Loading genres..."}
              </output>
            )}
            {sort === "rating" && genreUnavailable && (
              <p className="tv-filter-status tv-error" role="alert">
                Ratings could not be loaded for some titles; they are listed
                last.
              </p>
            )}
            {selectedGenres.length > 0 && genreUnavailable && (
              <p className="tv-filter-status tv-error" role="alert">
                Genres could not be loaded for some titles; they are excluded
                from this filter.
              </p>
            )}
            {availabilityLoading && (
              <output className="tv-filter-status">
                Checking availability in sources...
              </output>
            )}
            {availabilityErrors.length > 0 && (
              <p className="tv-filter-status tv-error" role="alert">
                Some availability checks failed. Only confirmed titles are
                included. {availabilityErrors.slice(0, 2).join(" ")}
              </p>
            )}

            {moviesState.status === "loading" && (
              <output className="tv-message">Loading your collection...</output>
            )}
            {moviesState.status === "unavailable" && (
              <div className="tv-message tv-error" role="alert">
                {moviesState.message}
              </div>
            )}
            {moviesState.status === "ready" && refreshError && (
              <div className="tv-message tv-error" role="alert">
                {refreshError}
              </div>
            )}
            {moviesState.status === "ready" && visibleMovies.length === 0 && (
              <div className="tv-message">
                {movies.length === 0
                  ? "Your collection is empty."
                  : availableOnly && availabilityLoading
                    ? "Checking availability in sources..."
                    : "No titles match these filters."}
              </div>
            )}
            {moviesState.status === "ready" && visibleMovies.length > 0 && (
              <section className="tv-grid" aria-label="Titles">
                {visibleMovies.map((movie) => {
                  const mainGenre = catalog[movie.id]?.genres[0];
                  const rating = catalog[movie.id]?.rating;
                  return (
                    <button
                      key={movie.id}
                      type="button"
                      className="tv-card tv-focusable"
                      data-tv-movie-id={movie.id}
                      aria-label={`${movie.title}${movie.releaseYear ? `, ${movie.releaseYear}` : ""}${mainGenre ? `, ${mainGenre}` : ""}${movie.watched ? ", watched" : ""}${rating != null ? `, TMDB rating ${rating.toFixed(1)} out of 10` : ""}`}
                      onClick={() => openMovie(movie)}
                    >
                      <TvPoster movie={movie} rating={rating} />
                      <span className="tv-card-title">{movie.title}</span>
                      <span className="tv-card-meta">
                        <span className="tv-card-meta-details">
                          <span>
                            {movie.releaseYear ? `${movie.releaseYear} · ` : ""}
                            {movie.mediaType === "MOVIE" ? "Movie" : "Series"}
                          </span>
                          {movie.watched && (
                            <span className="tv-card-watched">Watched</span>
                          )}
                        </span>
                        {mainGenre && (
                          <span className="tv-card-genre">{mainGenre}</span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </section>
            )}
          </main>
        </>
      )}

      {routeMovieId && (
        <main
          ref={detailPage}
          className="tv-details-page"
          aria-labelledby={selected ? "tv-details-title" : undefined}
          inert={confirmingDelete}
          onKeyDownCapture={() => {
            initialDetailFocusPending.current = false;
          }}
          onPointerDownCapture={() => {
            initialDetailFocusPending.current = false;
          }}
        >
          {selected ? (
            <>
              <div className="tv-dialog-poster">
                <TvPoster movie={selected} />
              </div>
              <div ref={detailContent} className="tv-dialog-content">
                <div className="tv-title-row">
                  <h1 id="tv-details-title">{selected.title}</h1>
                  <div className="tv-title-actions">
                    <button
                      ref={watchedButton}
                      type="button"
                      className="tv-watched-action tv-icon-action tv-focusable"
                      data-tv-initial-focus
                      disabled={updatingWatched || deleting}
                      aria-label={
                        updatingWatched
                          ? "Saving watched status"
                          : selected.watched
                            ? "Mark as unwatched"
                            : "Mark as watched"
                      }
                      title={
                        selected.watched
                          ? "Mark as unwatched"
                          : "Mark as watched"
                      }
                      onClick={() => void toggleWatched()}
                    >
                      {selected.watched ? (
                        <EyeOff size={20} aria-hidden="true" />
                      ) : (
                        <Eye size={20} aria-hidden="true" />
                      )}
                    </button>
                    <button
                      ref={deleteButton}
                      type="button"
                      className="tv-delete-action tv-icon-action tv-focusable"
                      disabled={updatingWatched}
                      aria-label="Delete"
                      title="Delete from collection"
                      onClick={() => {
                        setActionError("");
                        setConfirmingDelete(true);
                      }}
                    >
                      <Trash2 size={20} aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <p className="tv-eyebrow">
                  {selected.mediaType === "MOVIE" ? "MOVIE" : "TV SERIES"}
                  {selected.releaseYear ? ` · ${selected.releaseYear}` : ""}
                  {detailsState.status === "ready" &&
                    detailsState.details &&
                    detailsState.details.directors.length > 0 &&
                    ` · ${detailsState.details.directors.join(", ")}`}
                </p>
                {detailsState.status === "loading" && (
                  <output className="tv-detail-message">
                    Loading title details...
                  </output>
                )}
                {detailsState.status === "ready" &&
                  (detailsState.details ? (
                    <TvDetailsSummary details={detailsState.details} />
                  ) : (
                    <p className="tv-detail-message">
                      No matching details were found.
                    </p>
                  ))}
                <div className="tv-detail-actions">
                  {detailsState.status === "ready" && detailsState.details && (
                    <section className="tv-trailer" aria-label="Trailer">
                      {detailsState.details.trailerKey ? (
                        <button
                          ref={trailerPlayButton}
                          type="button"
                          className="tv-trailer-button tv-focusable"
                          onClick={() => setTrailerPlaying(true)}
                        >
                          <Play size={20} aria-hidden="true" />
                          Watch trailer
                        </button>
                      ) : (
                        <p className="tv-detail-message">
                          No trailer found on TMDB.
                        </p>
                      )}
                    </section>
                  )}
                  <StreamingBadges
                    netflixWatchUrl={
                      detailsState.status === "ready" &&
                      detailsState.details?.netflixAvailable
                        ? (netflixLink?.url ??
                          netflixSearchUrl(detailsState.details.title))
                        : null
                    }
                    netflixLabel={
                      netflixLink && !netflixLink.search
                        ? "Open this title on Netflix"
                        : "Search Netflix for this title"
                    }
                    filmixUrl={
                      filmix?.status === "available" ? filmix.url : null
                    }
                    uaflixUrl={
                      uaflix?.status === "available" ? uaflix.url : null
                    }
                    megogoUrl={
                      megogo?.status === "available" ? megogo.url : null
                    }
                    linked
                  />
                </div>
                {detailsState.status === "ready" && detailsState.details && (
                  <TvCast cast={detailsState.details.cast} />
                )}
                {refreshError && (
                  <p className="tv-detail-message tv-error" role="alert">
                    {refreshError}
                  </p>
                )}
                {netflixLink?.error && (
                  <p className="tv-detail-message tv-error" role="alert">
                    Netflix title lookup failed. Netflix search will be used.
                  </p>
                )}
                {[
                  { provider: "megogo", availability: megogo },
                  { provider: "uaflix", availability: uaflix },
                  { provider: "filmix", availability: filmix },
                ].map(
                  ({ provider, availability }) =>
                    availability?.status === "unavailable" && (
                      <p
                        key={provider}
                        className="tv-detail-message tv-error"
                        role="alert"
                      >
                        {availability.message}
                      </p>
                    ),
                )}
                {detailsState.status === "unavailable" && (
                  <p className="tv-detail-message tv-error" role="alert">
                    {detailsState.message}
                  </p>
                )}
                {actionError && !confirmingDelete && (
                  <p className="tv-detail-message tv-error" role="alert">
                    {actionError}
                  </p>
                )}
              </div>
            </>
          ) : (
            <div className="tv-details-status">
              {moviesState.status === "loading" ? (
                <output>Loading title...</output>
              ) : (
                <>
                  <p role="alert">
                    {moviesState.status === "unavailable"
                      ? moviesState.message
                      : "This title is no longer in the collection."}
                  </p>
                  <button
                    type="button"
                    className="tv-filter-button tv-focusable"
                    data-tv-initial-focus
                    onClick={closeMovie}
                  >
                    Back to collection
                  </button>
                </>
              )}
            </div>
          )}
        </main>
      )}
      {confirmingDelete && selected && (
        <div className="tv-delete-overlay">
          <div
            ref={deleteDialog}
            className="tv-delete-confirm"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="tv-delete-title"
            aria-describedby="tv-delete-description"
          >
            <h2 id="tv-delete-title">Delete from collection?</h2>
            <p id="tv-delete-description">
              Remove {selected.title} from your collection?
            </p>
            {actionError && (
              <p className="tv-detail-message tv-error" role="alert">
                {actionError}
              </p>
            )}
            <div className="tv-delete-confirm-actions">
              <button
                ref={cancelDeleteButton}
                type="button"
                className="tv-delete-cancel tv-focusable"
                disabled={deleting}
                onClick={cancelDelete}
              >
                Cancel
              </button>
              <button
                type="button"
                className="tv-delete-action tv-focusable"
                disabled={deleting}
                onClick={() => void deleteMovie()}
              >
                {deleting ? "Deleting..." : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
      {trailerPlaying &&
        selected &&
        detailsState.status === "ready" &&
        detailsState.details?.trailerKey && (
          <div
            className="tv-trailer-overlay"
            role="dialog"
            aria-modal="true"
            aria-label={`${selected.title} trailer`}
          >
            <iframe
              className="tv-trailer-fullscreen"
              src={`https://www.youtube-nocookie.com/embed/${detailsState.details.trailerKey}?autoplay=1&rel=0`}
              title={`${selected.title} trailer`}
              allow="autoplay; encrypted-media; picture-in-picture"
              allowFullScreen
            />
            <button
              ref={trailerStopButton}
              type="button"
              className="tv-trailer-stop tv-focusable"
              aria-label="Close trailer and return to details"
              onClick={() => {
                setTrailerPlaying(false);
                requestAnimationFrame(() => trailerPlayButton.current?.focus());
              }}
            >
              <X size={20} aria-hidden="true" />
              Back to details
            </button>
          </div>
        )}
    </div>
  );
}

function TvPoster({ movie, rating }: { movie: Movie; rating?: number | null }) {
  const poster = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<PosterState>({ status: "loading" });
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    const element = poster.current;
    if (!element) return;
    let active = true;
    let requested = false;
    let observer: IntersectionObserver | undefined;

    async function loadPoster() {
      if (requested) return;
      requested = true;
      try {
        const response = await fetch(`/api/movies/${movie.id}/poster`);
        const data: { posterUrl?: string | null; error?: string } =
          await response.json();
        if (!response.ok) {
          throw new Error(data.error || "Could not load this cover.");
        }
        if (active) setState({ status: "ready", url: data.posterUrl ?? null });
      } catch {
        if (active) setState({ status: "unavailable" });
      }
    }

    if (typeof IntersectionObserver === "undefined") {
      void loadPoster();
    } else {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            void loadPoster();
            observer?.disconnect();
          }
        },
        { rootMargin: "360px" },
      );
      observer.observe(element);
    }

    return () => {
      active = false;
      observer?.disconnect();
    };
  }, [movie.id]);

  const posterUrl = state.status === "ready" ? state.url : null;

  return (
    <div ref={poster} className="tv-poster">
      {posterUrl && !imageFailed ? (
        <Image
          src={posterUrl}
          alt=""
          fill
          sizes="(max-width: 720px) 42vw, (max-width: 1200px) 22vw, 15vw"
          onError={() => setImageFailed(true)}
        />
      ) : (
        <span className="tv-poster-placeholder">
          {state.status === "loading" ? (
            <span className="tv-poster-loading" />
          ) : (
            <Film size={34} aria-hidden="true" />
          )}
        </span>
      )}
      {rating != null && (
        <span className="tv-card-rating" aria-hidden="true">
          <Star size={14} />
          {rating.toFixed(1)}
        </span>
      )}
    </div>
  );
}

function TvDetailsSummary({ details }: { details: TmdbDetails }) {
  return (
    <>
      <div className="tv-detail-facts">
        {details.rating !== null && (
          <span className="tv-rating">★ {details.rating.toFixed(1)} / 10</span>
        )}
        {details.runtime !== null && (
          <span>
            {details.runtime} min
            {details.mediaType === "TV_SHOW" ? " / episode" : ""}
          </span>
        )}
        {details.genres.length > 0 && (
          <div className="tv-detail-genres">
            {details.genres.slice(0, 3).map((genre) => (
              <span key={genre}>{genre}</span>
            ))}
          </div>
        )}
      </div>
      <p className="tv-synopsis">
        {details.synopsis || "No synopsis available."}
      </p>
    </>
  );
}

function TvCast({ cast }: { cast: TmdbDetails["cast"] }) {
  return (
    <>
      <h3 className="tv-cast-label">Cast</h3>
      {cast.length > 0 ? (
        <ul className="tv-cast-list">
          {cast.map((person, index) => (
            <li key={`${person.id}-${index}`}>
              <a
                className="tv-focusable"
                href={`https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(person.name)}&go=Go`}
                target="_blank"
                rel="noreferrer"
                aria-label={`${person.name}, ${person.character || "Role unavailable"}`}
                title={`View ${person.name} on Wikipedia (opens in a new tab)`}
              >
                <CastPhoto name={person.name} url={person.photoUrl} />
                <strong>{person.name}</strong>
                <span>{person.character || "Role unavailable"}</span>
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="tv-detail-message">No cast information available.</p>
      )}
    </>
  );
}
