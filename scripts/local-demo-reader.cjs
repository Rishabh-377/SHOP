// Disposable loopback verification only. Never use this helper for cloud provisioning.
const { Pool } = require("pg");
const { randomBytes } = require("node:crypto");
const { directUrl } = require("./public-demo-db.cjs");
const { auditReader } = require("./public-demo-privileges.cjs");
const { fingerprint } = require("./public-demo-provision-audit.cjs");
async function localOperator() {
  if (process.env.SHOP_PUBLIC_DEMO_LOCAL_TEST !== "1" || process.env.RENDER || process.env.VERCEL_ENV)
    throw new Error("Local disposable verification only.");
  const url = directUrl(process.env.SHOP_DEMO_DIRECT_DATABASE_URL, true);
  const pool = new Pool({ connectionString: url.href, max: 1, connectionTimeoutMillis: 4000 });
  const client = await pool.connect();
  try { return await fingerprint(client, url); } finally { client.release(); await pool.end(); }
}
async function createLocalReader() {
  if (process.env.SHOP_PUBLIC_DEMO_LOCAL_TEST !== "1" || process.env.RENDER || process.env.VERCEL_ENV)
    throw new Error("Local disposable verification only.");
  const url = directUrl(process.env.SHOP_DEMO_DIRECT_DATABASE_URL, true);
  const pool = new Pool({ connectionString: url.href, max: 1, connectionTimeoutMillis: 4000 });
  const name = "shop_demo_reader_" + randomBytes(8).toString("hex");
  const password = randomBytes(32).toString("hex");
  const bad = "shop_demo_bad_" + randomBytes(8).toString("hex");
  const client = await pool.connect();
  let reader;
  try {
    await fingerprint(client, url);
    await client.query("BEGIN");
    await client.query("REVOKE TEMPORARY ON DATABASE shop_public_demo FROM PUBLIC");
    await client.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC");
    await client.query("REVOKE EXECUTE ON FUNCTION pg_catalog.lo_create(oid), pg_catalog.lo_creat(integer), pg_catalog.lo_from_bytea(oid, bytea), pg_catalog.lo_import(text), pg_catalog.lo_import(text, oid), pg_catalog.lo_put(oid, bigint, bytea), pg_catalog.lo_unlink(oid), pg_catalog.lowrite(integer, bytea), pg_catalog.lo_truncate(integer, integer), pg_catalog.lo_truncate64(integer, bigint) FROM PUBLIC;");
    await client.query("REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC");
    await client.query(`CREATE ROLE "${name}" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${password}'`);
    await client.query(`GRANT CONNECT ON DATABASE shop_public_demo TO "${name}"`);
    await client.query(`GRANT USAGE ON SCHEMA public, shop_demo_control TO "${name}"`);
    await client.query(`GRANT SELECT ON public.categories, public.products, public.coupons,
      public.indian_commerce_settings, public.product_tax_classifications, public.merchant_settings,
      public.storefront_workspace, public.storefront_revisions, shop_demo_control.control TO "${name}"`);
    await client.query(`ALTER ROLE "${name}" IN DATABASE shop_public_demo SET statement_timeout = '5s'`);
    await client.query("COMMIT");
    const readerUrl = new URL(url.href);
    readerUrl.username = name; readerUrl.password = password;
    reader = new Pool({ connectionString: readerUrl.href, max: 3, connectionTimeoutMillis: 4000, query_timeout: 5000 });
    const rc = await reader.connect();
    try {
      await auditReader(rc);
      for (const sql of ["UPDATE public.products SET title=title WHERE false", "UPDATE shop_demo_control.control SET marker=marker WHERE false",
        "DELETE FROM public.users WHERE false", "DELETE FROM public.orders WHERE false", "DELETE FROM public.refunds WHERE false", "DELETE FROM public.financial_documents WHERE false",
        "CREATE TABLE public.shop_demo_forbidden (id int)", "CREATE TEMP TABLE shop_demo_forbidden (id int)", "SELECT pg_catalog.lo_create(0)"]) {
        await rc.query("BEGIN");
        try {
          let denied = false;
          try { await rc.query(sql); } catch (e) { if (e.code !== "42501") throw e; denied = true; }
          if (!denied) throw new Error("Reader unexpectedly has write privileges.");
        } finally { await rc.query("ROLLBACK"); }
      }
    } finally { rc.release(); }
    await client.query("SET statement_timeout = '5s'");
    await client.query("SET default_transaction_read_only = on");
    let rejected = false;
    try { await auditReader(client); } catch { rejected = true; }
    await client.query("SET default_transaction_read_only = off");
    await client.query("RESET statement_timeout");
    if (!rejected) throw new Error("Privileged operator accepted as reader.");
    await client.query(`CREATE ROLE "${bad}" NOLOGIN`);
    await client.query(`GRANT UPDATE (title) ON public.products TO "${name}"`);
    const test = await reader.connect();
    try {
      rejected = false;
      try { await auditReader(test); } catch { rejected = true; }
      if (!rejected) throw new Error("Column write grant accepted.");
      await client.query(`REVOKE UPDATE (title) ON public.products FROM "${name}"`);
      await client.query(`GRANT SELECT ON public.orders TO "${name}"`);
      rejected = false;
      try { await auditReader(test); } catch { rejected = true; }
      if (!rejected) throw new Error("Unapproved financial read accepted.");
      await client.query(`REVOKE SELECT ON public.orders FROM "${name}"`);
      await client.query(`GRANT EXECUTE ON FUNCTION pg_catalog.lo_create(oid) TO "${name}"`);
      rejected = false;
      try { await auditReader(test); } catch { rejected = true; }
      if (!rejected) throw new Error("Large-object creation grant accepted.");
      await client.query(`REVOKE EXECUTE ON FUNCTION pg_catalog.lo_create(oid) FROM "${name}"`);
      await client.query(`GRANT "${bad}" TO "${name}"`);
      rejected = false;
      try { await auditReader(test); } catch { rejected = true; }
      if (!rejected) throw new Error("Role membership accepted.");
      await client.query(`REVOKE "${bad}" FROM "${name}"`);
    } finally { test.release(); }
    console.log("Restricted reader and negative privilege checks passed.");
    return readerUrl.href;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally { await reader?.end(); client.release(); await pool.end(); }
}
module.exports = { localOperator, createLocalReader };
