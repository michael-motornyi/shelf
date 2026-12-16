import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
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
