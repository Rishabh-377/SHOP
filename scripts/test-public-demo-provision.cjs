const { Pool } = require("pg");
const { directUrl } = require("./public-demo-db.cjs");
const { auditProvisioning } = require("./public-demo-provision-audit.cjs");
async function testProvisionGuards() {
  if (process.env.SHOP_PUBLIC_DEMO_LOCAL_TEST !== "1" || process.env.RENDER || process.env.VERCEL_ENV)
    throw new Error("Disposable local fixture required.");
  const url = directUrl(process.env.SHOP_DEMO_DIRECT_DATABASE_URL, true);
  const pool = new Pool({ connectionString: url.href, max: 1 });
  const client = await pool.connect();
  async function mustReject(sql) {
    await client.query("BEGIN");
    try {
      await client.query(sql);
      let rejected = false;
      try { await auditProvisioning(client, {}); } catch { rejected = true; }
      if (!rejected) throw new Error("Unsafe provisioning state accepted.");
    } finally { await client.query("ROLLBACK"); }
  }
  try {
    await client.query("BEGIN");
    try {
      await client.query("UPDATE shop_demo_control.control SET examples=NULL WHERE id=1");
      const state = await auditProvisioning(client, require("./public-demo-db.cjs").demoConfig);
      if (!state.marked) throw new Error("Partial initialization was not recognized.");
    } finally { await client.query("ROLLBACK"); }
    await mustReject("CREATE SCHEMA unexpected_demo; CREATE TABLE unexpected_demo.private_data (id integer)");
    await mustReject("UPDATE public._prisma_migrations SET checksum='invalid' WHERE finished_at IS NOT NULL");
    await mustReject("UPDATE public.products SET title='Unexpected operational product' WHERE id=(SELECT id FROM public.products LIMIT 1)");
    console.log("Provisioning negative checks passed for non-public objects, migration checksums and modified catalog.");
  } finally { client.release(); await pool.end(); }
}
module.exports = { testProvisionGuards };
