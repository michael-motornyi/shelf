import { findFilmixTitle } from "../../../src/lib/filmix.ts";
import {
  findMegogoTitle,
  MegogoCatalogRegionError,
} from "../../../src/lib/megogo.ts";
import { findTmdbDetails, findTmdbPoster } from "../../../src/lib/tmdb.ts";
import { findUaflixTitle } from "../../../src/lib/uaflix.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Cache-Control": "no-store",
};

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: cors });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS")
    return new Response(null, { headers: cors });
  if (request.method !== "GET")
    return json({ error: "Method not allowed." }, 405);

  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  const kind = url.searchParams.get("kind");
  if (
    !id ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(id) ||
    !kind ||
    !["details", "poster", "filmix", "uaflix", "megogo"].includes(kind)
  ) {
    return json({ error: "Invalid lookup." }, 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !anonKey) {
    console.error("Supabase URL or anonymous key is missing.");
    return json({ error: "Movie lookup is not configured." }, 503);
  }

  try {
    const movieUrl = new URL("/rest/v1/MovieItem", supabaseUrl);
    movieUrl.searchParams.set("id", `eq.${id}`);
    movieUrl.searchParams.set("select", "title,releaseYear,mediaType,tmdbId");
    const response = await fetch(movieUrl, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok)
      throw new Error(`Movie lookup failed: ${response.status}`);
    const movies = await response.json();
    if (!Array.isArray(movies) || movies.length !== 1) {
      return json({ error: "Movie not found." }, 404);
    }
    const movie = movies[0];
    if (kind === "filmix" || kind === "uaflix" || kind === "megogo") {
      const link =
        kind === "filmix"
          ? await findFilmixTitle(
              movie,
              Deno.env
                .get("FILMIX_API_ORIGINS")
                ?.split(",")
                .map((origin) => origin.trim()),
            )
          : kind === "uaflix"
            ? await findUaflixTitle(movie)
            : await findMegogoTitle(movie);
      return json({
        availability: link
          ? { status: "available", url: link }
          : { status: "not_found" },
      });
    }

    const token = Deno.env.get("TMDB_READ_ACCESS_TOKEN");
    if (!token) return json({ error: "TMDB lookup is not configured." }, 503);
    return kind === "details"
      ? json({ details: await findTmdbDetails(movie, token) })
      : json({ posterUrl: await findTmdbPoster(movie, token) });
  } catch (error) {
    console.error("TV provider lookup failed:", error);
    return json(
      {
        error:
          error instanceof MegogoCatalogRegionError
            ? error.message
            : "Unable to load movie information. Please try again.",
      },
      502,
    );
  }
});
