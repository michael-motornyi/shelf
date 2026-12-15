import type { Movie } from "./movie-filters";

const REFRESH_INTERVAL = 30_000;

export function watchMovieCollection(
  onMovies: (movies: Movie[]) => void,
  onError: (message: string) => void,
) {
  let controller: AbortController | null = null;
  let stopped = false;

  async function refresh(force = false) {
    if (stopped || (controller && !force)) return;
    controller?.abort();
    const request = new AbortController();
    controller = request;
    try {
      const response = await fetch("/api/movies?filter=all", {
        signal: request.signal,
        cache: "no-store",
      });
      const data: { movies?: Movie[]; error?: string } = await response.json();
      if (!response.ok || !Array.isArray(data.movies)) {
        throw new Error(data.error || "Could not load the movie collection.");
      }
      if (!request.signal.aborted && !stopped) onMovies(data.movies);
    } catch (error) {
      if (!request.signal.aborted && !stopped) {
        onError(
          error instanceof Error
            ? error.message
            : "Could not load the movie collection.",
        );
      }
    } finally {
      if (controller === request) controller = null;
    }
  }

  function refreshWhenVisible() {
    if (document.visibilityState === "visible") void refresh();
  }

  const interval = window.setInterval(refreshWhenVisible, REFRESH_INTERVAL);
  document.addEventListener("visibilitychange", refreshWhenVisible);
  window.addEventListener("focus", refreshWhenVisible);
  window.addEventListener("online", refreshWhenVisible);
  void refresh();

  return {
    refresh: () => void refresh(true),
    stop: () => {
      stopped = true;
      controller?.abort();
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      window.removeEventListener("focus", refreshWhenVisible);
      window.removeEventListener("online", refreshWhenVisible);
    },
  };
}
