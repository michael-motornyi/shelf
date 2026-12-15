import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { PrismaClient } from "@prisma/client";

export async function testDatabase() {
  const configured = process.env.SHELF_TEST_DATABASE_URL;
  assert.ok(
    configured,
    "Set SHELF_TEST_DATABASE_URL to a local test PostgreSQL database.",
  );
  const url = new URL(configured);
  assert.ok(
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname),
    "SHELF_TEST_DATABASE_URL must point to a local database.",
  );
  const schema = `shelf_test_${randomUUID().replaceAll("-", "")}`;
  url.searchParams.set("schema", schema);
  const databaseUrl = url.toString();
  const env = {
    ...process.env,
    DATABASE_URL: databaseUrl,
    DIRECT_URL: databaseUrl,
  };
  const migration = spawnSync(
    process.execPath,
    ["node_modules/prisma/build/index.js", "migrate", "deploy"],
    { env, encoding: "utf8" },
  );
  assert.equal(migration.status, 0, migration.stderr);
  const prisma = new PrismaClient({
    datasources: { db: { url: databaseUrl } },
  });
  return {
    databaseUrl,
    prisma,
    async close() {
      await prisma.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
      await prisma.$disconnect();
    },
  };
}

export async function testStorage() {
  const files = new Map();
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      const path = url.pathname;
      const send = (status, data) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(data));
      };
      const uploadPrefix = "/storage/v1/object/upload/sign/screenshots/";
      const signedPrefix = "/storage/v1/object/sign/screenshots/";
      const objectPrefix = "/storage/v1/object/screenshots/";
      if (path.startsWith(uploadPrefix)) {
        const name = decodeURIComponent(path.slice(uploadPrefix.length));
        if (req.method === "POST") {
          return send(200, {
            url: `/object/upload/sign/screenshots/${name}?token=test`,
          });
        }
        if (req.method === "PUT") {
          const bytes = [];
          for await (const chunk of req) bytes.push(chunk);
          files.set(name, {
            bytes: Buffer.concat(bytes),
            type: req.headers["content-type"],
          });
          return send(200, { Key: `screenshots/${name}` });
        }
      }
      if (path.startsWith(signedPrefix)) {
        const name = decodeURIComponent(path.slice(signedPrefix.length));
        if (req.method === "POST") {
          return send(200, {
            signedURL: `/object/sign/screenshots/${name}?token=test`,
          });
        }
        if (req.method === "GET") {
          const file = files.get(name);
          if (!file) return send(404, { message: "Not found" });
          res.writeHead(200, { "content-type": file.type });
          return res.end(file.bytes);
        }
      }
      if (path.startsWith(objectPrefix)) {
        const name = decodeURIComponent(path.slice(objectPrefix.length));
        if (req.method === "POST") {
          const request = new Request("http://localhost", {
            method: "POST",
            headers: { "content-type": req.headers["content-type"] },
            body: req,
            duplex: "half",
          });
          const form = await request.formData();
          const file = form.get("");
          files.set(name, {
            bytes: Buffer.from(await file.arrayBuffer()),
            type: file.type,
          });
          return send(200, { Id: name, Key: `screenshots/${name}` });
        }
        if (req.method === "GET") {
          const file = files.get(name);
          if (!file) return send(404, { message: "Not found" });
          res.writeHead(200, { "content-type": file.type });
          return res.end(file.bytes);
        }
      }
      if (
        path === "/storage/v1/object/screenshots" &&
        req.method === "DELETE"
      ) {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const { prefixes } = JSON.parse(Buffer.concat(chunks).toString());
        for (const name of prefixes) files.delete(name);
        return send(200, []);
      }
      send(404, { message: "Unexpected storage request" });
    } catch (error) {
      console.error("Storage test server error:", error);
      res.writeHead(500);
      res.end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  return {
    url,
    files,
    close: () =>
      new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  };
}
