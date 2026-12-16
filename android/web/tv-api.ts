import { z } from "zod";
import {
  findMegogoTitle,
  MegogoCatalogRegionError,
} from "../../src/lib/megogo.ts";

type Fetch = typeof globalThis.fetch;

const MegogoMovieSchema = z.object({
  title: z.string(),
  releaseYear: z.number().int().nullable(),
  mediaType: z.enum(["MOVIE", "TV_SHOW"]),
});

export function installApi(supabaseUrl: string, publishableKey: string) {
  const originalFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = createTvFetch(originalFetch, supabaseUrl, publishableKey);
}

export function createTvFetch(
  request: Fetch,
  supabaseUrl: string,
  publishableKey: string,
): Fetch {
  return async (input, init) => {
    const url = new URL(
      input instanceof Request ? input.url : input.toString(),
      location.href,
    );
    if (
      url.origin !== location.origin ||
      (url.pathname !== "/api/movies" &&
        !url.pathname.startsWith("/api/movies/"))
    ) {
      return request(input, init);
    }

    const method = (
      init?.method ?? (input instanceof Request ? input.method : "GET")
    ).toUpperCase();
    const headers = new Headers({
      apikey: publishableKey,
      Authorization: `Bearer ${publishableKey}`,
    });
    const match = url.pathname.match(
      /^\/api\/movies\/([^/]+)(?:\/(details|poster|filmix|uaflix|megogo))?$/,
    );
    const signal =
      init?.signal ?? (input instanceof Request ? input.signal : undefined);

    if (url.pathname === "/api/movies" && method === "GET") {
      const readiness = await request(
        new URL("/rest/v1/rpc/tv_access_ready", supabaseUrl),
        { headers, signal, cache: "no-store" },
      );
      if (!readiness.ok || (await readiness.json()) !== true) {
        return apiError(
          "TV access is not configured in Supabase. Apply the Android TV migration.",
          503,
        );
      }
      const target = new URL("/rest/v1/MovieItem", supabaseUrl);
      target.searchParams.set(
        "select",
        "id,title,releaseYear,mediaType,watched",
      );
      target.searchParams.set("order", "createdAt.desc");
      const response = await request(target, {
        headers,
        signal,
        cache: "no-store",
      });
      if (!response.ok)
        return apiError("Unable to load the collection.", response.status);
      return Response.json({ movies: await response.json() });
    }

    if (match && !match[2] && method === "PATCH") {
      const body =
        typeof init?.body === "string" ? JSON.parse(init.body) : null;
      if (
        !body ||
        typeof body.watched !== "boolean" ||
        Object.keys(body).length !== 1
      ) {
        return apiError("Invalid watched status.", 400);
      }
      const target = new URL("/rest/v1/MovieItem", supabaseUrl);
      target.searchParams.set("id", `eq.${decodeURIComponent(match[1])}`);
      target.searchParams.set(
        "select",
        "id,title,releaseYear,mediaType,watched",
      );
      headers.set("Content-Type", "application/json");
      headers.set("Prefer", "return=representation");
      const response = await request(target, {
        method: "PATCH",
        headers,
        body: JSON.stringify(body),
        signal,
      });
      if (!response.ok)
        return apiError("Unable to update watched status.", response.status);
      const movies = await response.json();
      if (!Array.isArray(movies) || movies.length !== 1) {
        return apiError("Movie not found.", 404);
      }
      return Response.json({ movie: movies[0] });
    }

    if (match && !match[2] && method === "DELETE") {
      const target = new URL("/rest/v1/MovieItem", supabaseUrl);
      target.searchParams.set("id", `eq.${decodeURIComponent(match[1])}`);
      target.searchParams.set("select", "id");
      headers.set("Prefer", "return=representation");
      const response = await request(target, {
        method: "DELETE",
        headers,
        signal,
      });
      if (!response.ok)
        return apiError("Unable to delete the title.", response.status);
      const movies = await response.json();
      if (!Array.isArray(movies) || movies.length !== 1)
        return apiError("Movie not found.", 404);
      return Response.json({ success: true });
    }

    if (
      match?.[2] === "megogo" &&
      method === "GET" &&
      location.origin === "https://appassets.androidplatform.net"
    ) {
      try {
        const target = new URL("/rest/v1/MovieItem", supabaseUrl);
        target.searchParams.set("id", `eq.${decodeURIComponent(match[1])}`);
        target.searchParams.set("select", "title,releaseYear,mediaType");
        const response = await request(target, { headers, signal });
        if (!response.ok)
          return apiError("Unable to load the title.", response.status);
        const movies = z.array(MegogoMovieSchema).parse(await response.json());
        if (movies.length !== 1) return apiError("Movie not found.", 404);

        const proxyRequest: Fetch = async (input, init) => {
          const source = new URL(
            input instanceof Request ? input.url : input.toString(),
          );
          if (source.origin !== "https://megogo.net")
            throw new Error("Invalid MEGOGO request.");
          const proxy = new URL(`/__megogo${source.pathname}`, location.origin);
          proxy.search = source.search;
          const controller = new AbortController();
          const sources = [signal, init?.signal].filter(
            (value): value is AbortSignal => value != null,
          );
          const abort = () => controller.abort();
          for (const sourceSignal of sources) {
            if (sourceSignal.aborted) abort();
            else sourceSignal.addEventListener("abort", abort, { once: true });
          }
          try {
            const result = await request(proxy, {
              ...init,
              signal: controller.signal,
            });
            const body = await result.text();
            return new Response(body, {
              status: result.status,
              statusText: result.statusText,
              headers: result.headers,
            });
          } finally {
            for (const sourceSignal of sources)
              sourceSignal.removeEventListener("abort", abort);
          }
        };
        const link = await findMegogoTitle(movies[0], proxyRequest);
        return Response.json({
          availability: link
            ? { status: "available", url: link }
            : { status: "not_found" },
        });
      } catch (error) {
        if (signal?.aborted) throw error;
        console.error("MEGOGO availability lookup failed:", error);
        return apiError(
          error instanceof MegogoCatalogRegionError
            ? error.message
            : "Unable to check MEGOGO availability. Please try again later.",
          502,
        );
      }
    }

    if (match?.[2] && method === "GET") {
      const target = new URL("/functions/v1/tv-lookup", supabaseUrl);
      target.searchParams.set("id", decodeURIComponent(match[1]));
      target.searchParams.set("kind", match[2]);
      return request(target, { headers, signal });
    }

    return apiError("Unsupported TV request.", 404);
  };
}

function apiError(message: string, status: number) {
  return Response.json({ error: message }, { status });
}
