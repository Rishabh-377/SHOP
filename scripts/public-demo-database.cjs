const { Pool } = require("pg");
const { validatePublicDemo } = require("./public-demo-config.cjs");
let pool, cached, expires = 0;
async function verifyPublicDemoDatabase() {
  validatePublicDemo();
  if (cached && Date.now() < expires) return cached;
  pool ??= new Pool({ connectionString: process.env.DATABASE_URL, max: 1,
    connectionTimeoutMillis: 5000, idleTimeoutMillis: 10000, statement_timeout: 5000,
    application_name: "shop-public-demo-readiness", options: "-c default_transaction_read_only=on -c timezone=UTC" });
  cached = (async () => {
    try {
      const result = await pool.query(`SELECT current_database() AS database, current_setting('transaction_read_only') AS read_only, marker, examples FROM shop_demo_control.control WHERE id = 1`);
      if (result.rows.length !== 1 || result.rows[0].database !== "shop_public_demo" ||
          !result.rows[0].examples || result.rows[0].read_only !== "on" || result.rows[0].marker !== "shop-public-demo-v1") throw new Error("Invalid demo database.");
      return true;
    } catch { throw new Error("Public demo database is not provisioned or available."); }
  })();
  expires = Date.now() + 10000;
  try { return await cached; } catch (error) { cached = undefined; expires = 0; throw error; }
}
module.exports = { verifyPublicDemoDatabase };
