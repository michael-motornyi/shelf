import { z } from "zod";

const resultsSchema = z.object({
  results: z.object({
    bindings: z.array(
      z.object({ netflix: z.object({ value: z.string().regex(/^\d{6,8}$/) }) }),
    ),
  }),
});

export async function findNetflixTitleUrl(
  tmdbUrl: string,
  signal: AbortSignal,
  request: typeof fetch = fetch,
): Promise<string | null> {
  const match = /^https:\/\/www\.themoviedb\.org\/(movie|tv)\/([1-9]\d*)$/.exec(
    tmdbUrl,
  );
  if (!match) throw new Error("Invalid TMDB title URL.");

  const property = match[1] === "movie" ? "P4947" : "P4983";
  const url = new URL("https://query.wikidata.org/sparql");
  url.searchParams.set(
    "query",
    `SELECT DISTINCT ?netflix WHERE { ?item wdt:${property} "${match[2]}"; wdt:P1874 ?netflix. } LIMIT 3`,
  );
  url.searchParams.set("format", "json");
  const response = await request(url, { signal });
  if (!response.ok)
    throw new Error(`Netflix title lookup failed (HTTP ${response.status}).`);
  const data = resultsSchema.parse(await response.json());
  const ids = [
    ...new Set(data.results.bindings.map((item) => item.netflix.value)),
  ];
  return ids.length === 1 ? `https://www.netflix.com/title/${ids[0]}` : null;
}

export function netflixSearchUrl(title: string): string {
  const url = new URL("https://www.netflix.com/search");
  url.searchParams.set("q", title);
  return url.toString();
}
