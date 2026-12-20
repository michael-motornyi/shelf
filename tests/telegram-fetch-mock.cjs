const { appendFileSync } = require("node:fs");

const realFetch = globalThis.fetch;
const image = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
  "base64",
);
const multiImage = Buffer.concat([image, Buffer.from("multi")]);
const browserImage = Buffer.concat([image, Buffer.from("browser")]);
const tmdbTitles = [
  { title: "Test Film", releaseYear: 2020, mediaType: "MOVIE" },
  { title: "Browser Film", releaseYear: 2020, mediaType: "MOVIE" },
  { title: "The Innocent", releaseYear: 2021, mediaType: "TV_SHOW" },
  { title: "God's Crooked Lines", releaseYear: 2022, mediaType: "MOVIE" },
  { title: "Another Film", releaseYear: null, mediaType: "MOVIE" },
];

globalThis.fetch = async (input, init) => {
  const url =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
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
      if (url.endsWith("/multi.jpg")) return new Response(multiImage);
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
        : {
            items: imageUrl.endsWith(multiImage.toString("base64"))
              ? [
                  {
                    title: "The Innocent",
                    releaseYear: 2021,
                    mediaType: "TV_SHOW",
                  },
                  {
                    title: "God's Crooked Lines",
                    releaseYear: 2022,
                    mediaType: "MOVIE",
                  },
                  {
                    title: "Another Film",
                    releaseYear: null,
                    mediaType: "MOVIE",
                  },
                ]
              : imageUrl.endsWith(browserImage.toString("base64"))
                ? [tmdbTitles[1]]
                : [tmdbTitles[0]],
          };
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
  if (url.startsWith("https://api.themoviedb.org/3/")) {
    const target = new URL(url);
    if (target.pathname.includes("/search/")) {
      const index = tmdbTitles.findIndex(
        (item) => item.title === target.searchParams.get("query"),
      );
      if (index < 0) return Response.json({ results: [] });
      const item = tmdbTitles[index];
      return Response.json({
        results: [
          {
            id: index + 1,
            title: item.title,
            name: item.title,
            release_date: item.releaseYear ? `${item.releaseYear}-01-01` : "",
            first_air_date: item.releaseYear ? `${item.releaseYear}-01-01` : "",
          },
        ],
      });
    }
    const id = Number(target.pathname.split("/")[3]);
    const item = tmdbTitles[id - 1];
    if (!item) throw new Error("Unexpected TMDB test title");
    if (target.pathname.endsWith("/translations")) {
      return Response.json({
        id,
        translations: [
          {
            iso_639_1: "en",
            iso_3166_1: "US",
            data: { title: item.title, name: item.title },
          },
        ],
      });
    }
    if (target.pathname.endsWith("/alternative_titles")) {
      return Response.json({ id, titles: [], results: [] });
    }
    return Response.json({
      id,
      title: item.title,
      name: item.title,
      original_language: "en",
    });
  }
  return realFetch(input, init);
};
