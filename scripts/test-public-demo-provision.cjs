const assert = require("node:assert/strict");
const { Pool } = require("pg");
const { directUrl, demoConfig } = require("./public-demo-db.cjs");
const { controlDdl, historyDdl } = require("./public-demo-schema.cjs");
const { auditProvisioning, migrations } = require("./public-demo-provision-audit.cjs");

async function testProvisionGuards() {
  if (process.env.SHOP_PUBLIC_DEMO_LOCAL_TEST !== "1" || process.env.RENDER || process.env.VERCEL_ENV)
    throw new Error("Disposable local fixture required.");
  const url = directUrl(process.env.SHOP_DEMO_DIRECT_DATABASE_URL, true);
  const pool = new Pool({ connectionString: url.href, max: 1 });
  const client = await pool.connect();
  const audit = () => auditProvisioning(client, demoConfig);
  const drift = { message: "Unexpected demo database objects or schema drift." };

  async function transaction(work) {
    await client.query("BEGIN");
    try { await work(); } finally { await client.query("ROLLBACK"); }
  }
  async function mustReject(sql, reason, unmarked = false) {
    await transaction(async () => {
      if (unmarked) {
        // Roll back these fixture-only DDL changes after each case.
        await client.query("DROP SCHEMA shop_demo_control CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public");
      }
      assert.deepEqual(await audit(), { marked: !unmarked });
      await client.query(sql);
      await assert.rejects(audit, reason);
    });
  }

  try {
    await client.query("SET search_path TO pg_catalog; SET quote_all_identifiers TO off");
    await transaction(async () => {
      assert.deepEqual(await audit(), { marked: true });
      await client.query("UPDATE shop_demo_control.control SET examples=NULL WHERE id=1");
      assert.deepEqual(await audit(), { marked: true });
    });
    await transaction(async () => {
      await client.query("DROP SCHEMA shop_demo_control CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public");
      assert.deepEqual(await audit(), { marked: false });
      await client.query(controlDdl);
      await client.query("INSERT INTO shop_demo_control.control (id, marker) VALUES (1, 'shop-public-demo-v1')");
      assert.deepEqual(await audit(), { marked: true });
      await client.query(historyDdl);
      assert.deepEqual(await audit(), { marked: true });
      const [name, { sql, checksum }] = migrations.entries().next().value;
      await client.query("SET LOCAL search_path TO public, pg_catalog");
      await client.query(sql);
      await client.query("SET LOCAL search_path TO pg_catalog");
      await assert.rejects(audit, { message: "Demo migration history does not match its schema." });
      await client.query(`INSERT INTO public._prisma_migrations (id, migration_name, checksum, finished_at)
        VALUES ('disposable-fixture', $1, $2, now())`, [name, checksum]);
      assert.deepEqual(await audit(), { marked: true });
    });
    await mustReject("CREATE SCHEMA unexpected_demo; CREATE TABLE unexpected_demo.private_data (id integer)", drift);
    await mustReject("CREATE DOMAIN public.foreign_domain AS text", drift, true);
    await mustReject("CREATE FUNCTION public.unexpected() RETURNS integer LANGUAGE sql AS 'SELECT 1'", drift, true);
    await mustReject("CREATE SCHEMA unexpected_demo; CREATE SEQUENCE unexpected_demo.private_seq", drift, true);
    await mustReject("CREATE PUBLICATION demo_unexpected", drift, true);
    await mustReject("ALTER TABLE public.products ADD COLUMN unexpected text", drift);
    await mustReject("ALTER TABLE public.products DISABLE TRIGGER ALL", drift);
    await mustReject("ALTER TABLE public.financial_documents DISABLE TRIGGER financial_documents_immutable", drift);
    await mustReject("ALTER TABLE public.products ALTER COLUMN reserved_count SET DEFAULT 42", drift);
    await mustReject("DROP INDEX public.products_slug_key; CREATE INDEX products_slug_key ON public.products(title)", drift);
    await mustReject("UPDATE public._prisma_migrations SET checksum='invalid' WHERE finished_at IS NOT NULL",
      { message: "Demo migration history does not match its schema." });
    await mustReject("DELETE FROM public._prisma_migrations WHERE migration_name=(SELECT max(migration_name) FROM public._prisma_migrations)",
      { message: "Demo migration history does not match its schema." });
    await mustReject("UPDATE public.products SET title='Unexpected operational product' WHERE id=(SELECT id FROM public.products LIMIT 1)",
      { message: "Unexpected or incomplete demo records in products." });
    await mustReject("UPDATE public.indian_commerce_settings SET configuration='{}' WHERE id='store'",
      { message: "Unexpected or incomplete demo records in indian_commerce_settings." });
    await mustReject(`UPDATE public.product_tax_classifications SET classification=
      jsonb_set(classification::jsonb, '{rateBps}', CASE WHEN classification::jsonb->>'rateBps'='500'
      THEN '1200'::jsonb ELSE '500'::jsonb END)::text`,
      { message: "Unexpected or incomplete demo records in product_tax_classifications." });
    await mustReject(`UPDATE public.product_tax_classifications SET classification=
      (classification::jsonb || '{"unapproved":true}'::jsonb)::text`,
      { message: "Unexpected or incomplete demo records in product_tax_classifications." });
    await mustReject("DELETE FROM public.product_tax_classifications WHERE product_id=(SELECT product_id FROM public.product_tax_classifications LIMIT 1)",
      { message: "Missing synthetic records in product_tax_classifications." });
    console.log("Provisioning checks passed for pristine and marked controls, interrupted seeding, schema drift, migration history and exact synthetic records.");
  } finally { client.release(); await pool.end(); }
}
module.exports = { testProvisionGuards };
