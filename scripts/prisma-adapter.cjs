const { resolve } = require("node:path");
const { fileURLToPath } = require("node:url");

function createDatabaseAdapter(connectionString) {
  if (connectionString?.startsWith("file:")) {
    const { PrismaBetterSqlite3 } = require("@prisma/adapter-better-sqlite3");
    const path = connectionString.startsWith("file://") ? fileURLToPath(connectionString) : connectionString.slice(5);
    if (!path || /[?#]/.test(path)) throw new Error("Use a SQLite file path without URL options.");
    const filename = path === ":memory:" ? path : resolve("prisma", path);
    // Keep synchronous driver lock waits short. Retriable transactions yield between attempts.
    const factory = new PrismaBetterSqlite3({ url: filename, timeout: 100 }, { timestampFormat: "unixepoch-ms" });
    const connect = factory.connect.bind(factory);
    factory.connect = async () => serializeSqliteConnection(await connect());
    return factory;
  }
  if (/^postgres(?:ql)?:\/\//.test(connectionString ?? "")) {
    if (["commercial-demo", "local-development"].includes(process.env.SHOP_ENV)) {
      throw new Error("The local SHOP launcher requires SQLite.");
    }
    const { PrismaPg } = require("@prisma/adapter-pg");
    const url = new URL(connectionString);
    const schema = url.searchParams.get("schema") ?? "public";
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(schema)) throw new Error("Invalid PostgreSQL schema.");
    url.searchParams.delete("schema");
    return new PrismaPg({ connectionString: url.href, max: 10, connectionTimeoutMillis: 5000, idleTimeoutMillis: 10000, options: `-c search_path=${schema},pg_catalog -c timezone=UTC` }, { schema });
  }
  throw new Error("Configure a supported SQLite or PostgreSQL database URL.");
}

// Prisma's SQLite adapter uses one synchronous connection. Keep ordinary statements
// outside another request's interactive transaction on that same connection.
function serializeSqliteConnection(connection) {
  let queue = Promise.resolve();
  async function acquire() {
    const previous = queue;
    let release;
    queue = new Promise(resolve => { release = resolve; });
    await previous;
    return release;
  }
  async function run(operation) {
    const release = await acquire();
    try { return await operation(); } finally { release(); }
  }
  const query = connection.queryRaw.bind(connection);
  const execute = connection.executeRaw.bind(connection);
  const transaction = connection.startTransaction.bind(connection);
  connection.queryRaw = input => run(() => query(input));
  connection.executeRaw = input => run(() => execute(input));
  connection.startTransaction = async isolation => {
    const release = await acquire();
    try {
      const tx = await transaction(isolation);
      for (const action of ["commit", "rollback"]) {
        const finish = tx[action].bind(tx);
        tx[action] = async () => {
          try { return await finish(); } finally { release(); }
        };
      }
      return tx;
    } catch (error) {
      release();
      throw error;
    }
  };
  return connection;
}

module.exports = { createDatabaseAdapter };
