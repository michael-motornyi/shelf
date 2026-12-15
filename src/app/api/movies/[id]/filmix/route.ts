import { requireApiAccess } from "@/lib/access";
import { findFilmixTitle } from "@/lib/filmix";
import { prisma } from "@/lib/prisma";
import type { StreamingAvailability } from "@/lib/streaming-availability";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await requireApiAccess(request);
  if (denied) return denied;
  const { id } = await params;
  const movie = await prisma.movieItem.findUnique({
    where: { id },
    select: { title: true, releaseYear: true, mediaType: true },
  });
  if (!movie)
    return Response.json({ error: "Movie not found." }, { status: 404 });
  try {
    const url = await findFilmixTitle(
      movie,
      process.env.FILMIX_API_ORIGINS?.split(",").map((origin) => origin.trim()),
    );
    const availability: StreamingAvailability = url
      ? { status: "available", url }
      : { status: "not_found" };
    return Response.json(
      { availability },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Filmix availability lookup failed:", error);
    return Response.json(
      { error: "Unable to check Filmix availability. Please try again later." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
