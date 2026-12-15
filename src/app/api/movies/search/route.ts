import { z } from "zod";
import { requireApiAccess } from "@/lib/access";
import { searchTmdbTitles } from "@/lib/tmdb";

export async function GET(request: Request) {
  const denied = await requireApiAccess(request);
  if (denied) return denied;
  const query = z
    .string()
    .trim()
    .min(2)
    .max(200)
    .safeParse(new URL(request.url).searchParams.get("query"));
  if (!query.success) {
    return Response.json(
      { error: "Enter a title between 2 and 200 characters." },
      { status: 400 },
    );
  }
  const token = process.env.TMDB_READ_ACCESS_TOKEN;
  if (!token) {
    return Response.json(
      { error: "Set TMDB_READ_ACCESS_TOKEN to search by name." },
      { status: 503 },
    );
  }
  try {
    const results = await searchTmdbTitles(query.data, token);
    return Response.json(
      { results },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("TMDB title search failed:", error);
    return Response.json(
      { error: "Unable to search TMDB. Please try again." },
      { status: 502 },
    );
  }
}
