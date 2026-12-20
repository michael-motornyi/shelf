import { z } from "zod";
import { askVision } from "../vision.ts";

const ClassificationSchema = z.object({
  category: z.enum(["MOVIE", "OTHER"]),
  confidence: z.number().min(0).max(1),
});

export async function classifier(imageUrl: string) {
  const result = await askVision(
    'Classify this screenshot. Respond only with JSON: {"category":"MOVIE","confidence":0.95} or {"category":"OTHER","confidence":0.95}. Use MOVIE when it clearly shows a movie or TV show title, poster, streaming UI, or recommendation, including a title in a social media caption. Otherwise use OTHER.',
    imageUrl,
    ClassificationSchema,
    "screenshot_classification",
  );
  return result;
}
