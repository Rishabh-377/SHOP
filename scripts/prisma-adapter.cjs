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
    return new PrismaPg({ connectionString: url.href, max: process.env.SHOP_ENV === "public-demo" ? 3 : 10, connectionTimeoutMillis: 5000, idleTimeoutMillis: 10000, options: process.env.SHOP_ENV === "public-demo" ? "-c default_transaction_read_only=on -c timezone=UTC" : `-c search_path="${schema}",pg_catalog -c timezone=UTC` }, { schema });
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
