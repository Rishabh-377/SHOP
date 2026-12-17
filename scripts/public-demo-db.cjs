const { Pool } = require("pg");
const { spawnSync } = require("node:child_process");
const { existsSync } = require("node:fs");
const { resolve } = require("node:path");
const catalog = require("./demo-catalog.cjs");
const examples = require("./public-demo-examples.json");

function directUrl(value, local = false) {
  let url;
  try { url = new URL(value); } catch { throw new Error("Configure the dedicated direct demo database URL."); }
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (!["postgres:", "postgresql:"].includes(url.protocol) || url.pathname !== "/shop_public_demo" ||
      !url.username || !url.password || url.hash || url.hostname.includes("-pooler.") ||
      [...url.searchParams.keys()].some(k => !["sslmode", "schema", "channel_binding"].includes(k) || url.searchParams.getAll(k).length > 1) ||
      (url.searchParams.get("schema") ?? "public") !== "public" ||
      (local ? !loopback : loopback || !["require", "verify-full"].includes(url.searchParams.get("sslmode"))))
    throw new Error("Use a dedicated direct PostgreSQL demo connection with safe options.");
  return url;
}
const config = {
  merchant: { legalName: "SHOP India Demonstration", tradeName: "SHOP India Demo", registration: "REGULAR",
    gstin: "27AAAAA0000A1Z2", supplierState: "27", registeredAddress: "Synthetic Mumbai premises 400001",
    dispatchAddress: "Synthetic Mumbai premises 400001", dispatchState: "27", priceMode: "EXCLUSIVE",
    invoicePrefix: "SIM", eInvoice: "B2C_OUTSIDE_MANDATE" },
  shipping: { coverageReference: "Synthetic demo PIN coverage only", excludedPins: [], zones: [
    { name: "Mumbai demo", state: "27", priority: 10, pins: ["400001"], ranges: [], price: 7000, freeAt: 149900, estimatedDays: [2, 3] },
    { name: "Bengaluru demo", state: "29", priority: 20, pins: ["560001"], ranges: [], price: 10000, freeAt: 149900, estimatedDays: [3, 6] },
  ] },
};
async function seed(client) {
  await client.query("BEGIN");
  try {
    const unexpected = await client.query(`SELECT
      (SELECT count(*) FROM users) + (SELECT count(*) FROM orders) + (SELECT count(*) FROM refunds) +
      (SELECT count(*) FROM checkout_attempts) + (SELECT count(*) FROM products WHERE id NOT LIKE 'demo8d1-%') +
      (SELECT count(*) FROM categories WHERE id NOT LIKE 'demo8d1-%') AS count`);
    if (Number(unexpected.rows[0].count)) throw new Error("Unexpected operational records in demo database.");
    await client.query("INSERT INTO indian_commerce_settings (id, configuration, revision, updated_at) VALUES ('store', $1, 1, now()) ON CONFLICT (id) DO NOTHING", [JSON.stringify(config)]);
    for (const [category, slug, description, entries] of catalog) {
      const categoryId = "demo8d1-cat-" + slug;
      await client.query("INSERT INTO categories (id, name, slug, description) VALUES ($1,$2,$3,$4) ON CONFLICT (id) DO NOTHING", [categoryId, category, slug, description]);
      for (const [index, [title, base, details, image]] of entries.entries()) {
        const productSlug = "demo-" + title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
        const id = "demo8d1-" + productSlug;
        const asset = /^[a-z0-9-]+$/.test(image) && existsSync(resolve("public/demo", image + ".webp")) ? "/demo/" + image + ".webp" : "/demo/image-unavailable.webp";
        const stock = [18, 32, 11, 24, 4, 8, 16][index % 7];
        await client.query(`INSERT INTO products (id,title,slug,description,price_in_cents,inventory_count,reserved_count,
          image_url,category_id,is_active,is_featured,currency,sku,updated_at)
          VALUES ($1,$2,$3,$4,$5,$6,0,$7,$8,true,$9,'inr',$10,now()) ON CONFLICT (id) DO NOTHING`,
          [id,title,productSlug,details + " " + description,base * 20,stock,asset,categoryId,index === 0,id]);
        const classification = { hsn: "0000", treatment: "TAXABLE", rateBps: index < 4 ? 500 : 1200,
          effectiveFrom: "2025-01-01", authority: "Synthetic demonstration only" };
        await client.query("INSERT INTO product_tax_classifications (product_id,effective_from,classification) VALUES ($1,'2025-01-01',$2) ON CONFLICT DO NOTHING", [id, JSON.stringify(classification)]);
        await client.query("INSERT INTO inventory_movements (id,product_id,type,available_delta,reserved_delta,reason) VALUES ($1,$2,'OPENING',$3,0,'Synthetic demo opening stock') ON CONFLICT (id) DO NOTHING", ["opening:" + id, id, stock]);
      }
    }
    await client.query("UPDATE shop_demo_control.control SET examples=$1 WHERE id=1 AND marker='shop-public-demo-v1'", [JSON.stringify(examples)]);
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; }
}
async function main() {
  if (process.env.SHOP_DEMO_PROVISION !== "shop_public_demo") throw new Error("Explicit demo provisioning confirmation is required.");
  const url = directUrl(process.env.SHOP_DEMO_DIRECT_DATABASE_URL, process.env.SHOP_PUBLIC_DEMO_LOCAL_TEST === "1");
  if (process.env.RENDER || process.env.VERCEL_ENV) throw new Error("Provisioning must run from an approved operator environment.");
  url.searchParams.delete("schema");
  const pool = new Pool({ connectionString: url.href, max: 1, connectionTimeoutMillis: 5000 });
  const client = await pool.connect();
  try {
    const identity = await client.query("SELECT current_database() AS db, pg_is_in_recovery() AS recovery, pg_try_advisory_lock(804001) AS locked");
    if (identity.rows[0].db !== "shop_public_demo" || identity.rows[0].recovery || !identity.rows[0].locked)
      throw new Error("Demo database identity or provisioning lock failed.");
    const marker = await client.query("SELECT to_regclass('shop_demo_control.control') AS name");
    if (!marker.rows[0].name) {
      const tables = await client.query("SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','v','m','S','p')");
      if (Number(tables.rows[0].count)) throw new Error("Refusing an unmarked nonempty database.");
      await client.query(`BEGIN; CREATE SCHEMA shop_demo_control;
        CREATE TABLE shop_demo_control.control (id integer PRIMARY KEY, marker text NOT NULL, examples jsonb);
        INSERT INTO shop_demo_control.control (id,marker) VALUES (1,'shop-public-demo-v1'); COMMIT;`);
    } else {
      const check = await client.query("SELECT marker FROM shop_demo_control.control WHERE id=1");
      if (check.rows[0]?.marker !== "shop-public-demo-v1") throw new Error("Unexpected demo database marker.");
    }
    const run = spawnSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy", "--config", "prisma.postgresql.config.ts"],
      { env: { ...process.env, DATABASE_URL: url.href }, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
    if (run.status !== 0) throw new Error("Demo migration failed. Inspect the direct connection and migration status locally.");
    await seed(client);
    console.log("Dedicated demo database provisioned. No operational transactions were created.");
  } finally { client.release(); await pool.end(); }
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { directUrl, seed };
