import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { encode } from "next-auth/jwt";
import { testDatabase } from "./integration-services.mjs";

const secret = randomBytes(32).toString("base64");
const authEnabled = process.env.SHELF_TEST_AUTH_DISABLED !== "true";
const filename = `${randomUUID()}.png`;
const image = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
  "base64",
);
let server;
let origin;
let output = "";
let database;
let directory;

before(async () => {
  await readFile(".next/BUILD_ID");
  database = await testDatabase();
  directory = await mkdtemp(path.join(os.tmpdir(), "shelf-access-test-"));
  const screenshotDirectory = path.join(directory, "uploads");
  await mkdir(screenshotDirectory);
  await writeFile(path.join(screenshotDirectory, filename), image);
  const port = await new Promise((resolve, reject) => {
    const socket = createServer();
    socket.on("error", reject);
    socket.listen(0, "127.0.0.1", () => {
      const address = socket.address();
      socket.close(() => resolve(address.port));
    });
  });
  origin = `http://localhost:${port}`;
  server = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      `${port}`,
    ],
    {
      env: {
        ...process.env,
        DATABASE_URL: database.databaseUrl,
        DIRECT_URL: database.databaseUrl,
        SCREENSHOT_STORAGE_DIR: screenshotDirectory,
        SUPABASE_URL: "",
        SUPABASE_SECRET_KEY: "",
        AUTH_ENABLED: String(authEnabled),
        AUTH_SECRET: secret,
        AUTH_GOOGLE_ID: authEnabled ? "integration-test-client" : "",
        AUTH_GOOGLE_SECRET: authEnabled ? "integration-test-secret" : "",
        AUTH_ALLOWED_EMAILS: authEnabled ? "owner@example.com" : "",
        AUTH_URL: origin,
        NODE_ENV: "production",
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
      const response = await fetch(`${origin}/api/auth/providers`);
      if (response.status === (authEnabled ? 200 : 503)) return;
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

test("database tables deny direct public access through row-level security", async () => {
  const rows = await database.prisma.$queryRaw`
    SELECT relname, relrowsecurity FROM pg_class
    WHERE relnamespace = current_schema()::regnamespace
      AND relname IN ('Screenshot', 'MovieItem', 'TelegramUpdate', '_prisma_migrations')
  `;
  assert.equal(rows.length, 4);
  assert.ok(rows.every((row) => row.relrowsecurity));
});

async function cookie(email, maxAge = 3600) {
  const name = "authjs.session-token";
  const token = await encode({
    secret,
    salt: name,
    token: { sub: "integration-test", email },
    maxAge,
  });
  return `${name}=${token}`;
}

test(
  "signed-out requests cannot read or mutate any vault endpoint",
  { skip: !authEnabled },
  async () => {
    for (const [url, method] of [
      ["/api/movies", "GET"],
      ["/api/movies", "POST"],
      ["/api/movies/search?query=Dune", "GET"],
      ["/api/movies/missing/details", "GET"],
      ["/api/movies/missing/filmix", "GET"],
      ["/api/movies/missing/uaflix", "GET"],
      ["/api/movies/missing/megogo", "GET"],
      ["/api/movies/missing/images", "GET"],
      ["/api/movies/missing/poster", "GET"],
      ["/api/movies/missing", "PATCH"],
      ["/api/movies/missing", "DELETE"],
      ["/api/upload", "POST"],
      ["/api/upload/complete", "POST"],
      [`/uploads/${filename}`, "GET"],
    ]) {
      const response = await fetch(`${origin}${url}`, { method });
      assert.equal(response.status, 401, `${method} ${url}`);
      assert.match(response.headers.get("cache-control"), /no-store/);
    }
    const page = await fetch(origin);
    const html = await page.text();
    assert.match(html, /\/login/);
    assert.doesNotMatch(html, /Drop screenshots here/);
  },
);

test(
  "rejected, expired and tampered sessions cannot access saved data",
  { skip: !authEnabled },
  async () => {
    for (const value of [
      await cookie("removed@example.com"),
      await cookie("owner@example.com", -3600),
      "authjs.session-token=invalid-token",
    ]) {
      const response = await fetch(`${origin}/api/movies`, {
        headers: { Cookie: value },
      });
      assert.equal(response.status, 401);
    }
  },
);

test(
  "an allowed session opens the vault and private images without caching them",
  { skip: !authEnabled },
  async () => {
    const headers = { Cookie: await cookie("OWNER@example.com") };
    const response = await fetch(`${origin}/api/movies`, { headers });
    assert.equal(response.status, 200);
    assert.ok(Array.isArray((await response.json()).movies));
    const page = await fetch(origin, { headers });
    assert.match(await page.text(), /Sign out/);
    const screenshot = await fetch(`${origin}/uploads/${filename}`, {
      headers,
    });
    assert.equal(screenshot.status, 200);
    assert.equal(screenshot.headers.get("cache-control"), "private, no-store");
    assert.equal(screenshot.headers.get("content-type"), "image/png");
    assert.deepEqual(Buffer.from(await screenshot.arrayBuffer()), image);
    const traversal = await fetch(`${origin}/uploads/not-an-image`, {
      headers,
    });
    assert.equal(traversal.status, 404);
  },
);

test("authenticated mutations require the same origin before processing input", async () => {
  const value = await cookie("owner@example.com");
  for (const requestOrigin of [undefined, "https://attacker.example"]) {
    for (const [url, method] of [
      ["/api/upload", "POST"],
      ["/api/upload/complete", "POST"],
      ["/api/movies", "POST"],
      ["/api/movies/missing", "PATCH"],
      ["/api/movies/missing", "DELETE"],
    ]) {
      const response = await fetch(`${origin}${url}`, {
        method,
        headers: {
          Cookie: value,
          ...(requestOrigin ? { Origin: requestOrigin } : {}),
        },
      });
      assert.equal(response.status, 403, `${method} ${url}`);
    }
  }
  const response = await fetch(`${origin}/api/upload`, {
    method: "POST",
    headers: {
      Cookie: value,
      Origin: origin,
      "Content-Type": "image/png",
    },
    body: new Uint8Array(),
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /non-empty/);
});

test("name entry validates queries and selected identities before contacting TMDB", async () => {
  const headers = {
    Cookie: await cookie("owner@example.com"),
    Origin: origin,
    "Content-Type": "application/json",
  };
  const search = await fetch(`${origin}/api/movies/search?query=x`, {
    headers,
  });
  assert.equal(search.status, 400);
  for (const body of [
    {},
    { tmdbId: -1, mediaType: "MOVIE" },
    { tmdbId: 123, mediaType: "PERSON" },
    { tmdbId: 123, mediaType: "MOVIE", title: "Unverified client title" },
  ]) {
    const response = await fetch(`${origin}/api/movies`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    assert.equal(response.status, 400);
  }
});

test("image optimization cannot expose private screenshots", async () => {
  const query = new URLSearchParams({
    url: `/uploads/${filename}`,
    w: "640",
    q: "75",
  });
  const response = await fetch(`${origin}/_next/image?${query}`);
  assert.equal(response.status, 400);
});

test(
  "Google sign-in uses a CSRF-protected OAuth redirect",
  { skip: !authEnabled },
  async () => {
    const csrf = await fetch(`${origin}/api/auth/csrf`);
    const { csrfToken } = await csrf.json();
    const cookies = csrf.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const response = await fetch(`${origin}/api/auth/signin/google`, {
      method: "POST",
      redirect: "manual",
      headers: { Cookie: cookies, Origin: origin },
      body: new URLSearchParams({ csrfToken, callbackUrl: origin }),
    });
    assert.equal(response.status, 302);
    const location = new URL(response.headers.get("location"));
    assert.equal(location.origin, "https://accounts.google.com");
    assert.equal(
      location.searchParams.get("client_id"),
      "integration-test-client",
    );
    assert.equal(
      location.searchParams.get("redirect_uri"),
      `${origin}/api/auth/callback/google`,
    );
    assert.equal(location.searchParams.get("code_challenge_method"), "S256");
  },
);

test(
  "disabled auth opens the vault, APIs and screenshots without Google configuration",
  { skip: authEnabled },
  async () => {
    const page = await fetch(origin);
    const html = await page.text();
    assert.match(html, /Drop screenshots here/);
    assert.doesNotMatch(html, /Sign out/);
    const login = await fetch(`${origin}/login`);
    assert.match(await login.text(), /NEXT_REDIRECT/);
    const movies = await fetch(`${origin}/api/movies`);
    assert.equal(movies.status, 200);
    assert.ok(Array.isArray((await movies.json()).movies));
    const screenshot = await fetch(`${origin}/uploads/${filename}`);
    assert.equal(screenshot.status, 200);
    assert.deepEqual(Buffer.from(await screenshot.arrayBuffer()), image);
    const upload = await fetch(`${origin}/api/upload`, {
      method: "POST",
      headers: { Origin: origin },
      body: new FormData(),
    });
    assert.equal(upload.status, 400);
    assert.match((await upload.json()).error, /Unsupported image format/);
    const google = await fetch(`${origin}/api/auth/signin/google`);
    assert.equal(google.status, 503);
    assert.equal(
      (await google.json()).error,
      "Google sign-in is currently disabled.",
    );
  },
);
