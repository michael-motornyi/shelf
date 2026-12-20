import {
  findTmdbCandidates,
  resolveTmdbEnglishTitle,
  type TmdbSearchResult,
} from "../tmdb.ts";
import { VisionError } from "../vision.ts";
import { classifier } from "./classifier.ts";
import { movieParser } from "./movieParser.ts";

type ResolvedMovie = NonNullable<
  Awaited<ReturnType<typeof resolveTmdbEnglishTitle>>
>;

export type ParsedResult =
  | {
      category: "MOVIE";
      items: ResolvedMovie[];
      rejected: string[];
      ambiguous: { title: string; candidates: TmdbSearchResult[] }[];
    }
  | { category: "OTHER"; items: [] };

export async function parseScreenshot(imageUrl: string): Promise<ParsedResult> {
  const classification = await classifier(imageUrl);
  if (classification.category !== "MOVIE") {
    return { category: "OTHER", items: [] };
  }

  const extracted = await movieParser(imageUrl);
  const token = process.env.TMDB_READ_ACCESS_TOKEN;
  if (!token)
    throw new VisionError(
      "TMDB_READ_ACCESS_TOKEN is required to verify English titles.",
    );
  const candidates = await Promise.all(
    extracted.map(async (item) => {
      const matches = await findTmdbCandidates(item, token);
      if (matches.length <= 1 || item.releaseYear === null) return matches;
      const yearMatches = matches.filter(
        (match) => match.releaseYear === item.releaseYear,
      );
      return yearMatches.length === 1 ? yearMatches : matches;
    }),
  );
  const resolved = await Promise.all(
    extracted.map((item, index) =>
      candidates[index].length === 1
        ? resolveTmdbEnglishTitle(
            { ...item, tmdbId: candidates[index][0].tmdbId },
            token,
          )
        : null,
    ),
  );
  const rejected = extracted
    .filter((_, index) => candidates[index].length <= 1 && !resolved[index])
    .map((item) => item.title);
  const ambiguous = extracted.flatMap((item, index) =>
    candidates[index].length > 1
      ? [{ title: item.title, candidates: candidates[index] }]
      : [],
  );
  const items = resolved.filter(
    (item, index): item is ResolvedMovie =>
      item !== null &&
      resolved.findIndex(
        (other) =>
          other?.tmdbId === item.tmdbId && other.mediaType === item.mediaType,
      ) === index,
  );
  return { category: "MOVIE", items, rejected, ambiguous };
}
