import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAccess } from "@/lib/access";
import { matchesExistingMovie } from "@/lib/movie-import";
import { prisma } from "@/lib/prisma";
import { resolveTmdbEnglishTitle } from "@/lib/tmdb";

export async function GET(request: Request) {
  const denied = await requireApiAccess(request);
  if (denied) return denied;
  const { searchParams } = new URL(request.url);
  const search = searchParams.get("search")?.trim();
  const filter = searchParams.get("filter") || "all";

  const items = await prisma.movieItem.findMany({
    orderBy: { createdAt: "desc" },
  });

  const filtered = items.filter((item) => {
    if (filter === "watched" && !item.watched) return false;
    if (filter === "unwatched" && item.watched) return false;
    if (!search) return true;
    return item.title.toLowerCase().includes(search.toLowerCase());
  });

  return NextResponse.json({ movies: filtered });
}

export async function POST(request: Request) {
  const denied = await requireApiAccess(request);
  if (denied) return denied;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = z
    .object({
      tmdbId: z.number().int().positive(),
      mediaType: z.enum(["MOVIE", "TV_SHOW"]),
    })
    .strict()
    .safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "Choose a movie or series from the search results." },
      { status: 400 },
    );
  }
  const token = process.env.TMDB_READ_ACCESS_TOKEN;
  if (!token) {
    return Response.json(
      { error: "Set TMDB_READ_ACCESS_TOKEN to add a title by name." },
      { status: 503 },
    );
  }
  let title: Awaited<ReturnType<typeof resolveTmdbEnglishTitle>>;
  try {
    title = await resolveTmdbEnglishTitle(
      {
        tmdbId: parsed.data.tmdbId,
        mediaType: parsed.data.mediaType,
        title: "",
        releaseYear: null,
      },
      token,
    );
  } catch (error) {
    console.error("TMDB selected title lookup failed:", error);
    return Response.json(
      {
        error: "Unable to load the selected title from TMDB. Please try again.",
      },
      { status: 502 },
    );
  }
  if (!title) {
    return Response.json(
      { error: "Unable to verify an English title for this selection." },
      { status: 422 },
    );
  }
  try {
    const candidates = await prisma.movieItem.findMany({
      where: {
        mediaType: title.mediaType,
        OR: [{ tmdbId: title.tmdbId }, { tmdbId: null }],
      },
      select: { tmdbId: true, title: true },
    });
    if (
      candidates.some((candidate) => matchesExistingMovie(title, candidate))
    ) {
      return Response.json(
        { error: "This title has already been added." },
        { status: 409 },
      );
    }
    const movie = await prisma.movieItem.create({
      data: {
        tmdbId: title.tmdbId,
        title: title.title,
        releaseYear: title.releaseYear,
        mediaType: title.mediaType,
      },
    });
    return Response.json({ movie }, { status: 201 });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return Response.json(
        { error: "This title has already been added by name." },
        { status: 409 },
      );
    }
    console.error("Adding selected title failed:", error);
    return Response.json(
      { error: "Unable to save the selected title." },
      { status: 500 },
    );
  }
}
