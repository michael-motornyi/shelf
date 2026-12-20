import {
  matchesExistingMovie,
  movieChoiceCandidatesSchema,
} from "@/lib/movie-import";
import { prisma } from "@/lib/prisma";
import { resolveTmdbEnglishTitle } from "@/lib/tmdb";

export async function saveMovieChoice(
  choiceId: string,
  tmdbId: number,
  token: string,
) {
  const choice = await prisma.movieChoice.findUnique({
    where: { id: choiceId },
  });
  if (!choice) return { status: "expired" as const };
  const candidates = movieChoiceCandidatesSchema.parse(choice.candidates);
  const candidate = candidates.find((item) => item.tmdbId === tmdbId);
  if (!candidate) return { status: "invalid" as const };
  const movie = await resolveTmdbEnglishTitle(
    { ...candidate, releaseYear: null },
    token,
  );
  if (!movie) return { status: "unverified" as const };
  const status = await prisma.$transaction(async (tx) => {
    const claimed = await tx.movieChoice.deleteMany({
      where: { id: choice.id },
    });
    if (!claimed.count) return "expired";
    const existing = await tx.movieItem.findMany({
      where: {
        mediaType: movie.mediaType,
        OR: [{ tmdbId: movie.tmdbId }, { tmdbId: null }],
      },
      select: { tmdbId: true, title: true },
    });
    if (existing.some((item) => matchesExistingMovie(movie, item)))
      return "existing";
    const created = await tx.movieItem.createMany({
      data: [
        {
          screenshotId: choice.screenshotId,
          tmdbId: movie.tmdbId,
          title: movie.title,
          releaseYear: movie.releaseYear,
          mediaType: movie.mediaType,
        },
      ],
      skipDuplicates: true,
    });
    return created.count ? "added" : "existing";
  });
  return { status, title: movie.title };
}
