import { requireApiAccess } from "@/lib/access";
import { prisma } from "@/lib/prisma";
import type { StreamingAvailability } from "@/lib/streaming-availability";
import { findUaflixTitle } from "@/lib/uaflix";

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
    const url = await findUaflixTitle(movie);
    const availability: StreamingAvailability = url
      ? { status: "available", url }
      : { status: "not_found" };
    return Response.json(
      { availability },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("UAFlix availability lookup failed:", error);
    return Response.json(
      { error: "Unable to check UAFlix availability. Please try again later." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
