import { z } from "zod";
import { requireApiAccess } from "@/lib/access";
import { saveMovieChoice } from "@/lib/movie-choice";
import { movieChoiceCandidatesSchema } from "@/lib/movie-import";
import { prisma } from "@/lib/prisma";

export async function GET(request: Request) {
  const denied = await requireApiAccess(request);
  if (denied) return denied;
  try {
    const choices = await prisma.movieChoice.findMany({
      select: { id: true, title: true, candidates: true },
    });
    return Response.json({
      choices: choices.map((choice) => ({
        ...choice,
        candidates: movieChoiceCandidatesSchema.parse(choice.candidates),
      })),
    });
  } catch (error) {
    console.error("Could not load movie choices:", error);
    return Response.json(
      { error: "Could not load movie choices." },
      { status: 500 },
    );
  }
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
  const input = z
    .object({
      choiceId: z.string().uuid(),
      tmdbId: z.number().int().positive(),
    })
    .strict()
    .safeParse(body);
  if (!input.success)
    return Response.json({ error: "Invalid movie choice." }, { status: 400 });
  const token = process.env.TMDB_READ_ACCESS_TOKEN;
  if (!token)
    return Response.json({ error: "TMDB is not configured." }, { status: 503 });
  try {
    const result = await saveMovieChoice(
      input.data.choiceId,
      input.data.tmdbId,
      token,
    );
    if (result.status === "expired")
      return Response.json(
        { error: "This choice has already been handled." },
        { status: 409 },
      );
    if (result.status === "invalid")
      return Response.json({ error: "Invalid movie choice." }, { status: 400 });
    if (result.status === "unverified")
      return Response.json(
        { error: "Could not verify an English title." },
        { status: 422 },
      );
    return Response.json(result);
  } catch (error) {
    console.error("Could not save movie choice:", error);
    return Response.json(
      { error: "Could not save movie choice. Please try again." },
      { status: 500 },
    );
  }
}
