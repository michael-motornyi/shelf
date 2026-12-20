import { z } from "zod";
import { askVision } from "../vision.ts";

export const MovieExtractionSchema = z.object({
  title: z.string().min(1),
  releaseYear: z.number().int().min(1888).max(2100).nullable(),
  mediaType: z.enum(["MOVIE", "TV_SHOW"]),
});

export type MovieExtraction = z.infer<typeof MovieExtractionSchema>;

const MovieExtractionsSchema = z.object({
  items: z.array(MovieExtractionSchema).min(1),
});

export async function movieParser(
  imageUrl: string,
): Promise<MovieExtraction[]> {
  const result = await askVision(
    "Identify every distinct movie or TV show in the screenshot, including all entries in a list. Use titles in captions or descriptions, including Ukrainian and Russian text; ignore unrelated device UI and dialogue subtitles. Different translations of the same title are one entry, not separate movies. For each entry, use its English title when shown or known; otherwise use the title shown, without guessing. Return JSON with an items array; each item has title, releaseYear (integer only if the year is visible and associated with this title in the screenshot, otherwise null; do not infer it), and mediaType (MOVIE or TV_SHOW).",
    imageUrl,
    MovieExtractionsSchema,
    "movie_extraction",
  );
  return result.items;
}
