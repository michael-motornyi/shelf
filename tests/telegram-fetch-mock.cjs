const { appendFileSync } = require("node:fs");

const realFetch = globalThis.fetch;
const image = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
  "base64",
);

globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input.url;
  if (url.startsWith("https://api.telegram.org/")) {
    if (url.endsWith("/getFile")) {
      const { file_id: fileId } = JSON.parse(init.body);
      if (fileId === "unavailable") {
        return Response.json({ ok: false }, { status: 503 });
      }
      return Response.json({
        ok: true,
        result: {
          file_path: `photos/${fileId}.jpg`,
          file_size: image.length,
        },
      });
    }
    if (url.includes("/file/bot")) {
      if (url.endsWith("/other.jpg")) return new Response("other");
      if (url.endsWith("/invalid.jpg")) return new Response("invalid");
      return new Response(image);
    }
    if (url.endsWith("/sendMessage")) {
      appendFileSync(process.env.TELEGRAM_TEST_REPLIES, `${init.body}\n`);
      return Response.json({ ok: true, result: {} });
    }
    throw new Error("Unexpected Telegram test request");
  }
  if (url.startsWith("http://vision.test/")) {
    const body = JSON.parse(init.body);
    const prompt = body.messages[0].content[0].text;
    const imageUrl = body.messages[0].content[1].image_url.url;
    await new Promise((resolve) => setTimeout(resolve, 50));
    const content = imageUrl.endsWith(Buffer.from("invalid").toString("base64"))
      ? {}
      : prompt.startsWith("Classify")
        ? {
            category: imageUrl.endsWith(Buffer.from("other").toString("base64"))
              ? "OTHER"
              : "MOVIE",
            confidence: 1,
          }
        : { title: "Test Film", releaseYear: 2020, mediaType: "MOVIE" };
    return Response.json({
      id: "test",
      object: "chat.completion",
      created: 1,
      model: "test",
      choices: [
        {
          index: 0,
          finish_reason: "stop",
          message: { role: "assistant", content: JSON.stringify(content) },
        },
      ],
    });
  }
  return realFetch(input, init);
};
