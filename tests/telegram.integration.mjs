import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, unlink } from "node:fs/promises";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { PrismaClient } from "@prisma/client";
import { encode } from "next-auth/jwt";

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

before(async () => {
  await readFile(".next/BUILD_ID");
  directory = await mkdtemp(path.join(os.tmpdir(), "shelf-telegram-test-"));
  const databaseUrl = `file:${path.join(directory, "test.db")}`;
  const env = {
    ...process.env,
    DATABASE_URL: databaseUrl,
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
  };
  const migration = spawnSync(
    process.execPath,
    ["node_modules/prisma/build/index.js", "migrate", "deploy"],
    { env, encoding: "utf8" },
  );
  assert.equal(migration.status, 0, migration.stderr);
  prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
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
  if (prisma) {
    const screenshots = await prisma.screenshot.findMany();
    for (const screenshot of screenshots) {
      await unlink(
        path.join(process.cwd(), "uploads", path.basename(screenshot.imageUrl)),
      );
    }
    await prisma.$disconnect();
  }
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
  const form = new FormData();
  form.append("files", new File([image], "test.png", { type: "image/png" }));
  const response = await fetch(`${origin}/api/upload`, {
    method: "POST",
    headers: {
      Origin: origin,
      Cookie: `authjs.session-token=${await encode({
        secret: authSecret,
        salt: "authjs.session-token",
        token: { sub: "integration-test", email: "owner@example.com" },
      })}`,
    },
    body: form,
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).results[0].status, "added");
  assert.equal(await prisma.movieItem.count(), 2);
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
