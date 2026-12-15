"use client";

import { Star, UserRound } from "lucide-react";
import Image from "next/image";
import { useEffect, useState } from "react";
import type { TmdbDetails } from "@/lib/tmdb";

type DetailsState =
  | { status: "loading" }
  | { status: "ready"; details: TmdbDetails }
  | { status: "unavailable"; message: string };

export function MovieInfo({
  id,
  onNetflixWatchUrlChange,
}: {
  id: string;
  onNetflixWatchUrlChange: (url: string | null) => void;
}) {
  const [state, setState] = useState<DetailsState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Changing the retry counter must reload the same movie.
  useEffect(() => {
    const controller = new AbortController();
    onNetflixWatchUrlChange(null);
    async function loadDetails() {
      try {
        const response = await fetch(`/api/movies/${id}/details`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) {
          setState({
            status: "unavailable",
            message: data.error || "Unable to load movie details.",
          });
        } else if (!data.details) {
          setState({
            status: "unavailable",
            message: "No matching movie details found on TMDB.",
          });
        } else {
          setState({ status: "ready", details: data.details });
          onNetflixWatchUrlChange(
            data.details.netflixAvailable
              ? `${data.details.url}/watch?locale=UA`
              : null,
          );
        }
      } catch {
        if (!controller.signal.aborted) {
          setState({
            status: "unavailable",
            message: "Unable to load movie details. Please try again.",
          });
        }
      }
    }
    void loadDetails();
    return () => controller.abort();
  }, [id, attempt, onNetflixWatchUrlChange]);

  if (state.status === "loading") {
    return <p className="details-message">Loading details from TMDB...</p>;
  }
  if (state.status === "unavailable") {
    return (
      <div className="details-message">
        <p role="alert">{state.message}</p>
        <button
          type="button"
          className="details-retry"
          onClick={() => {
            setState({ status: "loading" });
            setAttempt((current) => current + 1);
          }}
        >
          Try again
        </button>
      </div>
    );
  }

  const { details } = state;
  return (
    <div className="movie-info">
      <div className="movie-info-header">
        <div className="movie-heading">
          <h2>{details.title}</h2>
        </div>
        <div className="movie-rating-summary">
          <div className="movie-rating">
            <Star size={18} aria-hidden="true" />
            <strong>
              {details.rating === null
                ? "Not rated"
                : `${details.rating.toFixed(1)} / 10`}
            </strong>
          </div>
          <p className="movie-runtime">
            Duration:{" "}
            <span>
              {details.runtime
                ? `${details.runtime} min${details.mediaType === "TV_SHOW" ? " / episode" : ""}`
                : "Runtime unknown"}
            </span>
          </p>
        </div>
      </div>
      {details.genres.length > 0 && (
        <div className="genre-list">
          {details.genres.map((genre) => (
            <span key={genre}>{genre}</span>
          ))}
        </div>
      )}
      <dl className="movie-facts">
        <div>
          <dt>Type</dt>
          <dd>{details.mediaType === "MOVIE" ? "Movie" : "Series"}</dd>
        </div>
        <div>
          <dt>
            {details.mediaType === "MOVIE" ? "Release date" : "First aired"}
          </dt>
          <dd>{details.releaseDate || "Unknown"}</dd>
        </div>
        {details.seasons !== null && (
          <div>
            <dt>Seasons</dt>
            <dd>{details.seasons}</dd>
          </div>
        )}
        {details.episodes !== null && (
          <div>
            <dt>Episodes</dt>
            <dd>{details.episodes}</dd>
          </div>
        )}
        {details.countries.length > 0 && (
          <div>
            <dt>Country</dt>
            <dd>{details.countries.join(", ")}</dd>
          </div>
        )}
      </dl>
      <h3 className="details-label">Overview</h3>
      <p className="movie-synopsis">
        {details.synopsis || "No synopsis available."}
      </p>
      {details.directors.length > 0 && (
        <p className="movie-crew">
          <strong>Director:</strong> {details.directors.join(", ")}
        </p>
      )}
      {details.creators.length > 0 && (
        <p className="movie-crew">
          <strong>Created by:</strong> {details.creators.join(", ")}
        </p>
      )}
      <h3 className="details-label cast-label">Cast</h3>
      {details.cast.length > 0 ? (
        <ul className="cast-list">
          {details.cast.map((person, index) => (
            <li key={`${person.id}-${index}`}>
              <a
                href={`https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(person.name)}&go=Go`}
                target="_blank"
                rel="noreferrer"
                aria-label={person.name}
                title={`View ${person.name} on Wikipedia (opens in a new tab)`}
              >
                <CastPhoto name={person.name} url={person.photoUrl} />
                <strong>{person.name}</strong>
              </a>
              <span>{person.character || "Role unavailable"}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="details-message">No cast information available.</p>
      )}
      <a
        className="tmdb-details-link"
        href={details.url}
        target="_blank"
        rel="noreferrer"
      >
        View on TMDB
      </a>
      <p className="streaming-attribution">
        Streaming availability in Ukraine (UA) by{" "}
        <a href="https://www.justwatch.com/ua" target="_blank" rel="noreferrer">
          JustWatch
        </a>
        .
      </p>
    </div>
  );
}

export function CastPhoto({ name, url }: { name: string; url: string | null }) {
  const [failed, setFailed] = useState(false);

  return (
    <div className="cast-photo">
      {url && !failed ? (
        <Image
          src={url}
          alt={name}
          fill
          sizes="120px"
          onError={() => setFailed(true)}
        />
      ) : (
        <>
          <UserRound size={36} aria-hidden="true" />
          <span>Photo unavailable</span>
        </>
      )}
    </div>
  );
}
