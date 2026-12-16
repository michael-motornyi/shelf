import { requireApiAccess } from "@/lib/access";
import { findMegogoTitle, MegogoCatalogRegionError } from "@/lib/megogo";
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
    const url = await findMegogoTitle(movie);
    const availability: StreamingAvailability = url
      ? { status: "available", url }
      : { status: "not_found" };
    return Response.json(
      { availability },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("MEGOGO availability lookup failed:", error);
    return Response.json(
      {
        error:
          error instanceof MegogoCatalogRegionError
            ? error.message
            : "Unable to check MEGOGO availability. Please try again later.",
      },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
