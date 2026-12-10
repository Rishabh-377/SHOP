import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it, vi } from "vitest";
import { PrismaClient, type Prisma } from "@/generated/prisma/client";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { createDatabaseAdapter, serializeSqliteConnection } from "../../scripts/prisma-adapter.cjs";
import { initializeDevelopmentDatabase } from "../../scripts/dev-database.cjs";

const BetterSqlite = createRequire(import.meta.url)("better-sqlite3") as typeof DatabaseSync;
const cleanup: Array<() => unknown> = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

function deferred() {
  let resolve!: () => void;
  const ready = new Promise<void>(done => { resolve = done; });
  return { ready, resolve };
}

function databaseFixture() {
  const dir = mkdtempSync(join(tmpdir(), "shop-adapter-test-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "test.db");
  const observer = new BetterSqlite(file);
  cleanup.push(() => observer.close());
  observer.exec("PRAGMA journal_mode=DELETE; CREATE TABLE probe (value INTEGER); INSERT INTO probe VALUES (0)");
  return { file, observer };
}

function fixtureClient(adapter: NonNullable<Prisma.PrismaClientOptions["adapter"]>) {
  const client = new PrismaClient({ adapter });
  cleanup.push(() => client.$disconnect());
  return client;
}

async function values(client: PrismaClient) {
  return (await client.$queryRaw<Array<{ value: bigint }>>`SELECT value FROM probe ORDER BY value`).map(row => Number(row.value));
}

it("cleans up a pinned-driver busy COMMIT before allowing queued SQLite statements to run", async () => {
  const { file, observer } = databaseFixture();
  const client = fixtureClient(createDatabaseAdapter(`file:${file}`));
  await client.$queryRaw`PRAGMA journal_mode=DELETE`;
  observer.exec("BEGIN");
  observer.prepare("SELECT value FROM probe").all();
  const written = deferred();
  const finish = deferred();
  const tx = client.$transaction(async db => {
    await db.$executeRaw`INSERT INTO probe VALUES (1)`;
    written.resolve();
    await finish.ready;
  }, { isolationLevel: "Serializable" });
  await written.ready;
  const queued = values(client);
  finish.resolve();
  await expect(tx).rejects.toMatchObject({ name: "DriverAdapterError", cause: { kind: "SocketTimeout", originalCode: "SQLITE_BUSY" } });
  await expect(queued).resolves.toEqual([0]);
  observer.exec("ROLLBACK");
  await client.$executeRaw`INSERT INTO probe VALUES (2)`;
  expect(observer.prepare("SELECT value FROM probe ORDER BY value").all().map(row => row.value)).toEqual([0, 2]);
});

it.each(["start", "rollback"] as const)("retires SQLite after an uncertain %s and prevents queued writes", async failure => {
  const { file, observer } = databaseFixture();
  const adapter = new PrismaBetterSqlite3({ url: file });
  const connect = adapter.connect.bind(adapter);
  const opened = deferred();
  const finish = deferred();
  adapter.connect = async () => {
    const connection = await connect();
    const start = connection.startTransaction.bind(connection);
    connection.startTransaction = async isolation => {
      const tx = await start(isolation);
      if (failure === "start") {
        opened.resolve();
        await finish.ready;
        throw new Error("fixture interrupted start");
      }
      const execute = tx.executeRaw.bind(tx);
      tx.executeRaw = query => {
        if (query.sql === "ROLLBACK") throw new Error("fixture interrupted rollback");
        return execute(query);
      };
      return tx;
    };
    return serializeSqliteConnection(connection);
  };
  const db = fixtureClient(adapter);
  const transaction = db.$transaction(async tx => {
    await tx.$executeRaw`INSERT INTO probe VALUES (1)`;
    opened.resolve();
    await finish.ready;
    throw new Error("fixture callback failure");
  });
  await opened.ready;
  const queued = db.$executeRaw`INSERT INTO probe VALUES (2)`.then(value => value);
  finish.resolve();
  await Promise.all([expect(transaction).rejects.toThrow(), expect(queued).rejects.toThrow(/SQLite connection is unavailable/)]);
  expect(observer.prepare("SELECT value FROM probe").all().map(row => row.value)).toEqual([0]);
});

it("rolls back a timed-out transaction before releasing an unrelated queued write", async () => {
  const { file, observer } = databaseFixture();
  const client = fixtureClient(createDatabaseAdapter(`file:${file}`));
  const entered = deferred();
  const resume = deferred();
  const result = client.$transaction(async tx => {
    await tx.$executeRaw`INSERT INTO probe VALUES (1)`;
    entered.resolve();
    await resume.ready;
  }, { timeout: 100 });
  await entered.ready;
  const queued = client.$executeRaw`INSERT INTO probe VALUES (2)`.then(value => value);
  const late = client.$transaction(tx => tx.$executeRaw`INSERT INTO probe VALUES (3)`, { maxWait: 25 });
  await expect(late).rejects.toMatchObject({ code: "P2028" });
  await queued;
  resume.resolve();
  await expect(result).rejects.toMatchObject({ code: "P2028" });
  expect(observer.prepare("SELECT value FROM probe ORDER BY value").all().map(row => row.value)).toEqual([0, 2]);
});

it("does not replay an ambiguous SQLite busy result, but bounds the established conflict retry policy", async () => {
  const { file, observer } = databaseFixture();
  const client = fixtureClient(createDatabaseAdapter(`file:${file}`));
  vi.doMock("./prisma", () => ({ prisma: client }));
  try {
    const { stockTransaction } = await import("./stock-transaction");
    observer.exec("BEGIN IMMEDIATE");
    const operation = vi.fn(tx => tx.$executeRaw`INSERT INTO probe VALUES (1)`);
    await expect(stockTransaction(operation)).rejects.toMatchObject({ code: "P2010", meta: { driverAdapterError: { cause: { originalCode: "SQLITE_BUSY" } } } });
    expect(operation).toHaveBeenCalledTimes(1);
    observer.exec("ROLLBACK");
    const conflict = Object.assign(new Error("fixture conflict"), { code: "P2034" });
    const retry = vi.fn(async () => { throw conflict; });
    await expect(stockTransaction(retry)).rejects.toBe(conflict);
    expect(retry).toHaveBeenCalledTimes(3);
    await client.$executeRaw`INSERT INTO probe VALUES (2)`;
    expect(observer.prepare("SELECT value FROM probe ORDER BY value").all().map(row => row.value)).toEqual([0, 2]);
  } finally { vi.doUnmock("./prisma"); }
});

it("initializes a private constrained database without overwriting an existing file", () => {
  const dir = mkdtempSync(join(tmpdir(), "shop-db-init-test-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "dev.db");
  initializeDevelopmentDatabase(path);
  expect(statSync(path).mode & 0o777).toBe(0o600);
  const original = readFileSync(path);
  expect(() => initializeDevelopmentDatabase(path)).toThrow(/EEXIST/);
  expect(readFileSync(path)).toEqual(original);
  const db = new DatabaseSync(path, { readOnly: true });
  cleanup.push(() => db.close());
  expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  expect(db.prepare("SELECT sql FROM sqlite_schema WHERE name='stock_reservations'").get()?.sql).toContain("stock_reservation_valid");
});

it("rejects PostgreSQL startup options before connecting", () => {
  const url = new URL("postgresql://fixture@127.0.0.1/test");
  url.searchParams.set("schema", "MerchantA");
  url.searchParams.set("options", "-c search_path=public");
  expect(() => createDatabaseAdapter(url.href)).toThrow(/URL options/);
});

it("rejects a generated client for the wrong provider without opening a connection", () => {
  const { assertGeneratedProvider } = createRequire(import.meta.url)("../../scripts/check-prisma-provider.cjs");
  expect(() => assertGeneratedProvider(PrismaClient, "postgres")).toThrow(/provider/i);
  expect(() => assertGeneratedProvider(PrismaClient, "sqlite")).not.toThrow();
});

it("detects a stale provider when generation switches in one checkout", () => {
  const dir = mkdtempSync(join(tmpdir(), "shop-provider-switch-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  symlinkSync(join(process.cwd(), "node_modules"), join(dir, "node_modules"), "dir");
  const config = join(dir, "prisma7.config.ts");
  writeFileSync(config, 'import { defineConfig } from "prisma/config"; export default defineConfig({ schema: "./schema.prisma" });');
  const check = join(process.cwd(), "scripts/check-prisma-provider.cjs");
  const file = join(dir, "generated", "client.ts");
  const probe = `
    const assert = require("node:assert/strict");
    const { assertGeneratedProvider } = require(process.argv[1]);
    const { PrismaClient } = require(process.argv[2]);
    assertGeneratedProvider(PrismaClient, process.argv[3]);
    assert.throws(() => assertGeneratedProvider(PrismaClient, process.argv[4]), /provider/i);
  `;
  for (const [schema, right, wrong] of [
    ["schema.prisma", "sqlite", "postgres"],
    ["schema.postgresql.prisma", "postgres", "sqlite"],
    ["schema.prisma", "sqlite", "postgres"],
  ]) {
    writeFileSync(join(dir, "schema.prisma"), readFileSync(join("prisma", schema), "utf8")
      .replace("../src/generated/prisma", "./generated"));
    execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "generate", "--config", config], { stdio: "pipe" });
    execFileSync(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "-e", probe, check, file, right, wrong], { stdio: "pipe" });
  }
}, 15000);
