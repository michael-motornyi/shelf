import process from "node:process";
import OpenAI from "openai";
import { zodResponseFormat } from "openai/helpers/zod";
import type { z } from "zod";

export class VisionError extends Error {}

export function createVisionClient() {
  const apiKey = process.env.VISION_API_KEY;

  if (!apiKey) {
    throw new VisionError(
      "VISION_API_KEY is not configured. Check your .env file.",
    );
  }

  return new OpenAI({
    apiKey,
    baseURL: process.env.VISION_API_BASE_URL || "https://api.openai.com/v1",
  });
}

export async function askVision<T extends z.ZodType>(
  prompt: string,
  imageUrl: string,
  schema: T,
  schemaName: string,
): Promise<z.output<T>> {
  const client = createVisionClient();

  let response: OpenAI.Chat.Completions.ChatCompletion;
  try {
    response = await client.chat.completions.create({
      model: process.env.VISION_MODEL || "gpt-4o-mini",
      response_format: zodResponseFormat(schema, schemaName),
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: prompt },
            { type: "image_url", image_url: { url: imageUrl, detail: "high" } },
          ],
        },
      ],
      max_tokens: 4096,
    });
  } catch (error) {
    console.error("Vision API request failed:", error);
    if (error instanceof OpenAI.APIError && error.status === 404) {
      throw new VisionError(
        "Vision model or API endpoint not found. Check VISION_MODEL and VISION_API_BASE_URL.",
      );
    }
    throw new VisionError(
      "Vision API request failed. Check that the provider is running and your model and credentials are configured correctly.",
    );
  }

  const choice = response.choices[0];
  if (choice?.finish_reason === "length") {
    throw new VisionError(
      "The vision model ran out of output tokens before returning an answer. Try another vision model.",
    );
  }
  if (!choice?.message?.content) {
    throw new VisionError(
      "The vision model returned an empty answer. Try again or use another vision model.",
    );
  }

  let result: unknown;
  try {
    result = JSON.parse(choice.message.content);
  } catch {
    throw new VisionError(
      "The vision model returned invalid JSON. Please try again.",
    );
  }

  const parsed = schema.safeParse(result);
  if (!parsed.success) {
    throw new VisionError(
      "The vision model returned incomplete or invalid information. Please try again or use another vision model.",
    );
  }
  return parsed.data;
}
