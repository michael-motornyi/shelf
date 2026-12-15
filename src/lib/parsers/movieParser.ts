import { z } from "zod";
import { askVision } from "@/lib/vision";

export const MovieExtractionSchema = z.object({
  title: z.string().min(1),
  releaseYear: z.number().int().min(1888).max(2100).nullable(),
  mediaType: z.enum(["MOVIE", "TV_SHOW"]),
});

export type MovieExtraction = z.infer<typeof MovieExtractionSchema>;

export async function movieParser(imageUrl: string): Promise<MovieExtraction> {
  return askVision(
    "Identify the primary movie or TV show in the screenshot, ignoring device UI. Return JSON with only title, releaseYear (integer or null if unknown), and mediaType (MOVIE or TV_SHOW).",
    imageUrl,
    MovieExtractionSchema,
    "movie_extraction",
  );
}
