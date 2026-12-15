import { requireApiAccess } from "@/lib/access";
import { prisma } from "@/lib/prisma";
import { findTmdbDetails } from "@/lib/tmdb";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await requireApiAccess(request);
  if (denied) return denied;
  const { id } = await params;
  const movie = await prisma.movieItem.findUnique({
    where: { id },
    select: { title: true, releaseYear: true, mediaType: true, tmdbId: true },
  });
  if (!movie)
    return Response.json({ error: "Movie not found." }, { status: 404 });

  const token = process.env.TMDB_READ_ACCESS_TOKEN;
  if (!token) {
    return Response.json(
      { error: "Set TMDB_READ_ACCESS_TOKEN in .env to load movie details." },
      { status: 503 },
    );
  }
  try {
    const details = await findTmdbDetails(movie, token);
    return Response.json(
      { details },
      {
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error) {
    console.error("TMDB details lookup failed:", error);
    return Response.json(
      {
        error:
          "Unable to load details from TMDB. Check your token and connection.",
      },
      { status: 502 },
    );
  }
}
