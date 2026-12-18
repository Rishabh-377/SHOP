const { Pool } = require("pg");
const { validatePublicDemo } = require("./public-demo-config.cjs");
const { auditReader } = require("./public-demo-privileges.cjs");
let pool, cached, expires = 0, retryAfter = 0;
// On demand only. Health probes never acquire a connection.
async function verifyPublicDemoDatabase() {
  if (!validatePublicDemo().postgres) throw new Error("Database access is disabled for the bundled demo.");
  if (cached && Date.now() < expires) return cached;
  if (Date.now() < retryAfter) throw new Error("Public demo database is not provisioned or available.");
  pool ??= new Pool({ connectionString: process.env.DATABASE_URL, max: 1,
    connectionTimeoutMillis: 4000, query_timeout: 4000, idleTimeoutMillis: 1000,
    application_name: "shop-public-demo-readiness" });
  if (!pool.listenerCount("error")) pool.on("error", () => { cached = undefined; expires = 0; });
  cached = (async () => {
    let client;
    try { client = await pool.connect(); return await auditReader(client); }
    catch { throw new Error("Public demo database is not provisioned or available."); }
    finally { client?.release(); }
  })();
  expires = Date.now() + 60000;
  try { return await cached; } catch (error) { cached = undefined; expires = 0; retryAfter = Date.now() + 5000; throw error; }
}
module.exports = { verifyPublicDemoDatabase };
