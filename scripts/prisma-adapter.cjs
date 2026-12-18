const { resolve } = require("node:path");
const { fileURLToPath } = require("node:url");

function createDatabaseAdapter(connectionString) {
  if (require("./public-demo-config.cjs").bundledPublicDemo()) throw new Error("Database access is disabled for the bundled demo.");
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
    if (["commercial-demo", "india-demo", "local-development"].includes(process.env.SHOP_ENV)) {
      throw new Error("The local SHOP launcher requires SQLite.");
    }
    if (process.env.SHOP_ENV === "public-demo" || process.env.SHOP_PUBLIC_DEMO === "1")
      require("./public-demo-config.cjs").validatePublicDemo();
    const { PrismaPg } = require("@prisma/adapter-pg");
    const url = new URL(connectionString);
    const schema = url.searchParams.get("schema") ?? "public";
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(schema)) throw new Error("Invalid PostgreSQL schema.");
    if (url.searchParams.has("options")) throw new Error("PostgreSQL URL options cannot override SHOP connection settings.");
    url.searchParams.delete("schema");
    if (process.env.SHOP_ENV === "public-demo") {
      const { Pool } = require("pg");
      const { createWorkGate } = require("./public-demo-work.cjs");
      const pool = new Pool({ connectionString: url.href, max: 3, connectionTimeoutMillis: 4000,
        query_timeout: 5000, idleTimeoutMillis: 1000 });
      const query = pool.query.bind(pool);
      const work = createWorkGate(3, 128, 2500);
      pool.query = (...args) => work(() => query(...args));
      return new PrismaPg(pool, { schema, disposeExternalPool: true });
    }
    return new PrismaPg({ connectionString: url.href, max: 10, connectionTimeoutMillis: 5000, idleTimeoutMillis: 10000, options: `-c search_path="${schema}",pg_catalog -c timezone=UTC` }, { schema });
  }
  throw new Error("Configure a supported SQLite or PostgreSQL database URL.");
}

// Prisma's SQLite adapter uses one synchronous connection. Keep ordinary statements
// outside another request's interactive transaction on that same connection.
function serializeSqliteConnection(connection) {
  let queue = Promise.resolve();
  let retired = false;
  let closing;
  const close = connection.dispose.bind(connection);

  function retire() {
    retired = true;
    closing ??= Promise.resolve().then(close);
    return closing;
  }

  async function acquire() {
    const previous = queue;
    let release;
    queue = new Promise(resolve => { release = resolve; });
    await previous;
    if (retired) {
      release();
      throw new Error("SQLite connection is unavailable after a transaction failure. Restart the local process.");
    }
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
  connection.dispose = async () => {
    if (closing) return closing;
    const release = await acquire();
    try { await retire(); } finally { release(); }
  };

  connection.startTransaction = async isolation => {
    const release = await acquire();
    let tx;
    try {
      tx = await transaction(isolation);
    } catch (error) {
      // The pinned adapter can acquire its mutex before BEGIN fails. Retire
      // this connection even if the driver cannot confirm its state.
      try { await retire(); } finally { release(); }
      throw error;
    }

    // Manage SQL termination here. Upstream commit/rollback only unlock its
    // mutex. A busy COMMIT can leave SQLite inside the previous transaction.
    tx.options = { ...tx.options, usePhantomQuery: true };
    const send = sql => tx.executeRaw({ sql, args: [], argTypes: [] });
    const unlock = tx.rollback.bind(tx);
    let ending;
    function finish(commit) {
      ending ??= (async () => {
        try {
          if (commit) {
            try { await send("COMMIT"); }
            catch (error) {
              await send("ROLLBACK");
              await unlock();
              return { error };
            }
          } else {
            await send("ROLLBACK");
          }
          await unlock();
          return {};
        } catch (error) {
          await retire();
          throw error;
        } finally {
          release();
        }
      })();
      return ending.then(result => {
        if (result.error) throw result.error;
      });
    }
    tx.commit = () => finish(true);
    tx.rollback = () => finish(false);
    return tx;
  };
  return connection;
}

module.exports = { createDatabaseAdapter, serializeSqliteConnection };
