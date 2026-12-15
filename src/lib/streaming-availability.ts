export type StreamingAvailability =
  | { status: "available"; url: string }
  | { status: "not_found" }
  | { status: "unavailable"; message: string };
