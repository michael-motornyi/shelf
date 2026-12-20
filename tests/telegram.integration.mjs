import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { encode } from "next-auth/jwt";
import { testDatabase } from "./integration-services.mjs";

const secret = "integration_webhook_secret";
const authSecret = "integration-auth-secret-that-is-long-enough";
const chatId = -100123;
const image = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
  "base64",
);
let directory;
let prisma;
let server;
let origin;
let output = "";
let database;
let screenshotDirectory;

before(async () => {
  await readFile(".next/BUILD_ID");
  directory = await mkdtemp(path.join(os.tmpdir(), "shelf-telegram-test-"));
  database = await testDatabase();
  screenshotDirectory = path.join(directory, "uploads");
  const databaseUrl = database.databaseUrl;
  const env = {
    ...process.env,
    DATABASE_URL: databaseUrl,
    DIRECT_URL: databaseUrl,
    SCREENSHOT_STORAGE_DIR: screenshotDirectory,
    SUPABASE_URL: "",
    SUPABASE_SECRET_KEY: "",
    AUTH_ENABLED: "true",
    AUTH_SECRET: authSecret,
    AUTH_GOOGLE_ID: "integration-test",
    AUTH_GOOGLE_SECRET: "integration-test",
    AUTH_ALLOWED_EMAILS: "owner@example.com",
    TELEGRAM_BOT_TOKEN: "123:test_token",
    TELEGRAM_WEBHOOK_SECRET: secret,
    TELEGRAM_CHAT_ID: String(chatId),
    TELEGRAM_TEST_REPLIES: path.join(directory, "replies.jsonl"),
    VISION_API_BASE_URL: "http://vision.test/v1",
    VISION_API_KEY: "test",
    VISION_MODEL: "test",
    TMDB_READ_ACCESS_TOKEN: "test-token",
  };
  prisma = database.prisma;
  const port = await new Promise((resolve, reject) => {
    const socket = createServer();
    socket.on("error", reject);
    socket.listen(0, "127.0.0.1", () => {
      const address = socket.address();
      socket.close(() => resolve(address.port));
    });
  });
  origin = `http://127.0.0.1:${port}`;
  server = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      String(port),
    ],
    {
      env: {
        ...env,
        AUTH_URL: origin,
        NODE_ENV: "production",
        NODE_OPTIONS: `--require=${path.join(process.cwd(), "tests/telegram-fetch-mock.cjs")}`,
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  server.stdout.on("data", (chunk) => {
    output += chunk;
  });
  server.stderr.on("data", (chunk) => {
    output += chunk;
  });
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error(output);
    try {
      const response = await fetch(`${origin}/api/telegram`, {
        method: "POST",
      });
      if (response.status === 401) return;
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Test server did not become ready:\n${output}`);
});

after(async () => {
  if (server && server.exitCode === null) {
    const exited = new Promise((resolve) => server.once("exit", resolve));
    server.kill("SIGTERM");
    await exited;
  }
  if (database) await database.close();
  if (directory) await rm(directory, { recursive: true, force: true });
});

function update(id, overrides = {}) {
  return {
    update_id: id,
    message: {
      message_id: id,
      chat: { id: chatId, type: "supergroup" },
      photo: [{ file_id: "photo" }],
      ...overrides,
    },
  };
}

function post(body, token = secret) {
  return fetch(`${origin}/api/telegram`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-telegram-bot-api-secret-token": token,
    },
    body: JSON.stringify(body),
  });
}

test("webhook authenticates requests and rejects other chats", async () => {
  assert.equal((await post(update(1), "wrong")).status, 401);
  assert.equal(
    (await post(update(2, { chat: { id: -999, type: "group" } }))).status,
    200,
  );
  assert.equal(await prisma.movieItem.count(), 0);
});

test("saves one result under concurrent Telegram retries and replies once", async () => {
  const responses = await Promise.all([post(update(10)), post(update(10))]);
  assert.ok(
    responses.some((response) => response.status === 200),
    output,
  );
  assert.equal((await post(update(10))).status, 200);
  const movies = await prisma.movieItem.findMany();
  assert.equal(movies.length, 1);
  assert.equal(movies[0].title, "Test Film");
  assert.equal(await prisma.telegramUpdate.count(), 1);
  assert.equal(await prisma.screenshot.count(), 1);
  const replies = (
    await readFile(path.join(directory, "replies.jsonl"), "utf8")
  )
    .trim()
    .split("\n")
    .map(JSON.parse);
  assert.equal(replies.length, 1);
  assert.match(replies[0].text, /Test Film/);
});

test("rejects oversized Telegram images and retains browser upload behavior", async () => {
  const tooLarge = update(11, {
    photo: [{ file_id: "large", file_size: 20 * 1024 * 1024 + 1 }],
  });
  assert.equal((await post(tooLarge)).status, 200);
  assert.equal((await post(tooLarge)).status, 200);
  assert.equal(await prisma.movieItem.count(), 1);
  const headers = {
    Origin: origin,
    Cookie: `authjs.session-token=${await encode({
      secret: authSecret,
      salt: "authjs.session-token",
      token: { sub: "integration-test", email: "owner@example.com" },
    })}`,
    "Content-Type": "application/json",
  };
  const response = await fetch(`${origin}/api/upload`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "image/png" },
    body: Buffer.concat([image, Buffer.from("browser")]),
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const { screenshotId } = await response.json();
  const complete = await fetch(`${origin}/api/upload/complete`, {
    method: "POST",
    headers,
    body: JSON.stringify({ screenshotId }),
  });
  assert.equal(complete.status, 200);
  assert.equal((await complete.json()).status, "added");
  const repeated = await fetch(`${origin}/api/upload/complete`, {
    method: "POST",
    headers,
    body: JSON.stringify({ screenshotId }),
  });
  assert.equal((await repeated.json()).status, "failed");
  assert.equal(await prisma.movieItem.count(), 2);
});

test("browser uploads reject images larger than the storage limit", async () => {
  const response = await fetch(`${origin}/api/upload`, {
    method: "POST",
    headers: {
      Origin: origin,
      Cookie: `authjs.session-token=${await encode({
        secret: authSecret,
        salt: "authjs.session-token",
        token: { sub: "integration-test", email: "owner@example.com" },
      })}`,
      "Content-Type": "image/png",
    },
    body: Buffer.alloc(20 * 1024 * 1024 + 1),
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /20 MB/);
});

test("reports unrecognized and failed images and retries Telegram download failures", async () => {
  for (const [id, fileId, expectedStatus] of [
    [12, "other", "PROCESSED"],
    [13, "invalid", "FAILED"],
  ]) {
    const body = update(id, { photo: [{ file_id: fileId }] });
    assert.equal((await post(body)).status, 200);
    assert.equal((await post(body)).status, 200);
    assert.equal(
      await prisma.screenshot.count({ where: { status: expectedStatus } }),
      expectedStatus === "PROCESSED" ? 3 : 1,
    );
  }
  const unavailable = update(14, {
    photo: [{ file_id: "unavailable" }],
  });

  assert.equal((await post(unavailable)).status, 500);
  assert.equal(await prisma.telegramUpdate.count({ where: { id: "14" } }), 0);
  assert.equal(await prisma.movieItem.count(), 2);
  const replies = (
    await readFile(path.join(directory, "replies.jsonl"), "utf8")
  )
    .trim()
    .split("\n")
    .map(JSON.parse);
  assert.equal(replies.length, 4);
  assert.match(replies[2].text, /couldn't identify/);
  assert.match(replies[3].text, /Could not add/);
});

test("deleting a movie removes its private screenshot", async () => {
  const movie = await prisma.movieItem.findFirstOrThrow({
    where: { screenshotId: { not: null } },
    include: { screenshot: true },
  });
  const filename = movie.screenshot.imageUrl.slice("/uploads/".length);
  const savedImage = await readFile(path.join(screenshotDirectory, filename));
  assert.ok(
    savedImage.equals(image) ||
      savedImage.equals(Buffer.concat([image, Buffer.from("browser")])),
  );
  const response = await fetch(`${origin}/api/movies/${movie.id}`, {
    method: "DELETE",
    headers: {
      Origin: origin,
      Cookie: `authjs.session-token=${await encode({
        secret: authSecret,
        salt: "authjs.session-token",
        token: { sub: "integration-test", email: "owner@example.com" },
      })}`,
    },
  });
  assert.equal(response.status, 200);
  await assert.rejects(readFile(path.join(screenshotDirectory, filename)), {
    code: "ENOENT",
  });
  assert.equal(
    await prisma.screenshot.findUnique({ where: { id: movie.screenshotId } }),
    null,
  );
});

test("browser and Telegram screenshots save multiple titles and keep shared images until the last deletion", async () => {
  const headers = {
    Origin: origin,
    Cookie: `authjs.session-token=${await encode({
      secret: authSecret,
      salt: "authjs.session-token",
      token: { sub: "integration-test", email: "owner@example.com" },
    })}`,
  };
  const upload = await fetch(`${origin}/api/upload`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "image/png" },
    body: Buffer.concat([image, Buffer.from("multi")]),
  });
  assert.equal(upload.status, 200);
  const { screenshotId } = await upload.json();
  const complete = await fetch(`${origin}/api/upload/complete`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ screenshotId }),
  });
  const result = await complete.json();
  assert.deepEqual(result.titles, [
    "The Innocent",
    "God's Crooked Lines",
    "Another Film",
  ]);
  assert.equal(
    (await post(update(20, { photo: [{ file_id: "multi" }] }))).status,
    200,
  );
  const replies = (
    await readFile(path.join(directory, "replies.jsonl"), "utf8")
  )
    .trim()
    .split("\n")
    .map(JSON.parse);
  assert.match(
    replies.at(-1).text,
    /Already on the shelf: The Innocent.*God's Crooked Lines.*Another Film/,
  );
  assert.equal(
    await prisma.movieItem.count({ where: { title: "The Innocent" } }),
    1,
  );

  const removeScreenshotMovies = async (id) => {
    const screenshot = await prisma.screenshot.findUniqueOrThrow({
      where: { id },
    });
    const filename = screenshot.imageUrl.slice("/uploads/".length);
    const movies = await prisma.movieItem.findMany({
      where: { screenshotId: id },
    });
    assert.equal(movies.length, 3);
    const remove = (movie) =>
      fetch(`${origin}/api/movies/${movie.id}`, { method: "DELETE", headers });
    assert.equal((await remove(movies[0])).status, 200);
    assert.ok(await readFile(path.join(screenshotDirectory, filename)));
    assert.equal(
      await prisma.movieItem.count({ where: { screenshotId: id } }),
      2,
    );
    const responses = await Promise.all(movies.slice(1).map(remove));
    assert.ok(responses.every((response) => response.status === 200));
    assert.equal(await prisma.screenshot.findUnique({ where: { id } }), null);
    await assert.rejects(readFile(path.join(screenshotDirectory, filename)), {
      code: "ENOENT",
    });
  };
  await removeScreenshotMovies(screenshotId);
  assert.equal(
    (await post(update(21, { photo: [{ file_id: "multi" }] }))).status,
    200,
  );
  const telegramMovie = await prisma.movieItem.findFirstOrThrow({
    where: { title: "The Innocent" },
  });
  await removeScreenshotMovies(telegramMovie.screenshotId);
});
