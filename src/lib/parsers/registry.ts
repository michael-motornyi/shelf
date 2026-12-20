import { classifier } from "./classifier.ts";
import { type MovieExtraction, movieParser } from "./movieParser.ts";

export type ParsedResult =
  | { category: "MOVIE"; item: MovieExtraction }
  | { category: "OTHER"; item: null };

export async function parseScreenshot(imageUrl: string): Promise<ParsedResult> {
  const classification = await classifier(imageUrl);
  if (classification.category !== "MOVIE") {
    return { category: "OTHER", item: null };
  }

  const item = await movieParser(imageUrl);
  return { category: "MOVIE", item };
}
