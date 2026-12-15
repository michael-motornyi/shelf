"use client";

import { Film, Plus, Search } from "lucide-react";
import Image from "next/image";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { Movie } from "@/lib/movie-filters";
import type { TmdbSearchResult } from "@/lib/tmdb";

export function TitleSearch({ onAdded }: { onAdded: (movie: Movie) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TmdbSearchResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const searchQuery = query.trim();

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    setResults(null);
    if (searchQuery.length < 2) {
      setSearching(false);
      return () => controller.abort();
    }
    setSearching(true);
    const timeout = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ query: searchQuery });
        const response = await fetch(`/api/movies/search?${params}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        const data: { results?: TmdbSearchResult[]; error?: string } =
          await response.json();
        if (!response.ok || !data.results) {
          throw new Error(data.error || "Unable to search for titles.");
        }
        if (!controller.signal.aborted) setResults(data.results);
      } catch (error) {
        if (!controller.signal.aborted) {
          setError(
            error instanceof Error
              ? error.message
              : "Unable to search for titles.",
          );
        }
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 300);
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [searchQuery]);

  async function add(result: TmdbSearchResult) {
    setAdding(true);
    setError("");
    try {
      const response = await fetch("/api/movies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tmdbId: result.tmdbId,
          mediaType: result.mediaType,
        }),
      });
      const data: { movie?: Movie; error?: string } = await response.json();
      if (!response.ok || !data.movie) {
        throw new Error(data.error || "Unable to add this title.");
      }
      onAdded(data.movie);
      setQuery("");
      setOpen(false);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Unable to add this title.",
      );
    } finally {
      setAdding(false);
    }
  }

  function closeOnEscape(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      input.current?.focus();
      setOpen(false);
    }
  }

  return (
    <search
      className="title-entry"
      aria-label="Add by name"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <label htmlFor="movie-name">Add by name</label>
      <div className="title-search-box">
        <Search size={18} aria-hidden="true" />
        <input
          ref={input}
          id="movie-name"
          type="search"
          aria-label="Movie or series name"
          aria-describedby="movie-name-help"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={closeOnEscape}
          placeholder="Search movies or series"
          maxLength={200}
          autoComplete="off"
          disabled={adding}
        />
      </div>
      <p id="movie-name-help">Type at least two characters to search TMDB.</p>
      {adding && (
        <output className="filter-message">Adding selected title...</output>
      )}
      {error && <p role="alert">{error}</p>}
      {open &&
        searchQuery.length >= 2 &&
        !adding &&
        (searching || results !== null) && (
          <div className="title-search-dropdown">
            {searching && (
              <output className="filter-message">Searching TMDB...</output>
            )}
            {results?.length === 0 && (
              <output className="filter-message">
                No matching titles found. Try another name.
              </output>
            )}
            {results && results.length > 0 && (
              <ul className="title-search-results" aria-label="Matching titles">
                {results.map((result) => (
                  <li key={`${result.mediaType}-${result.tmdbId}`}>
                    <button
                      type="button"
                      className="title-search-result"
                      onClick={() => void add(result)}
                      onKeyDown={closeOnEscape}
                    >
                      {result.posterUrl ? (
                        <Image
                          src={result.posterUrl}
                          alt=""
                          width={50}
                          height={75}
                        />
                      ) : (
                        <Film size={28} aria-hidden="true" />
                      )}
                      <span>
                        <strong>{result.title}</strong>
                        <span>
                          {result.releaseYear ?? "Year unknown"} ·{" "}
                          {result.mediaType === "MOVIE" ? "Movie" : "Series"}
                        </span>
                      </span>
                      <Plus size={18} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
    </search>
  );
}
