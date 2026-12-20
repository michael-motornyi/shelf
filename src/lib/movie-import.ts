import { z } from "zod";

export function matchesExistingMovie(
  movie: { tmdbId: number; aliases: readonly string[] },
  existing: { tmdbId: number | null; title: string },
) {
  return (
    existing.tmdbId === movie.tmdbId ||
    (existing.tmdbId === null &&
      movie.aliases.some(
        (name) =>
          name.trim().toLowerCase() === existing.title.trim().toLowerCase(),
      ))
  );
}

export function movieImportMessage(
  added: readonly string[],
  existing: readonly string[],
  rejected: readonly string[],
) {
  const messages = [];
  if (added.length) messages.push(`Added to the shelf: ${added.join(", ")}`);
  if (existing.length)
    messages.push(`Already on the shelf: ${existing.join(", ")}`);
  if (rejected.length)
    messages.push(
      `Could not verify an English title for: ${rejected.join(", ")}`,
    );
  return messages.join(". ");
}
export const movieChoiceCandidatesSchema = z
  .array(
    z.object({
      tmdbId: z.number().int().positive(),
      title: z.string().min(1),
      releaseYear: z.number().int().nullable(),
      mediaType: z.enum(["MOVIE", "TV_SHOW"]),
      posterUrl: z.string().nullable(),
    }),
  )
  .min(2);

export type MovieChoice = {
  id: string;
  title: string;
  candidates: z.infer<typeof movieChoiceCandidatesSchema>;
};

export function movieChoiceDetailsUrl(
  candidate: MovieChoice["candidates"][number],
) {
  return `https://www.themoviedb.org/${candidate.mediaType === "MOVIE" ? "movie" : "tv"}/${candidate.tmdbId}`;
}

export function movieChoiceButtons(choice: MovieChoice) {
  return choice.candidates.map((candidate) => ({
    text: `${candidate.title} (${candidate.releaseYear ?? "year unknown"})`,
    callbackData: `choice:${choice.id}:${candidate.tmdbId}`,
    detailsUrl: movieChoiceDetailsUrl(candidate),
  }));
}
