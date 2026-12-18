// Regenerate from a new, explicitly disposable loopback PostgreSQL 17 database.
const { Client } = require("pg");
const { directUrl } = require("./public-demo-db.cjs");
const { migrations } = require("./public-demo-provision-audit.cjs");
const { controlDdl, historyDdl, schemaSignature } = require("./public-demo-schema.cjs");
async function main() {
  if (process.env.SHOP_PUBLIC_DEMO_LOCAL_TEST !== "1" || process.env.SHOP_DEMO_SCHEMA_GENERATE !== "empty-disposable" ||
      process.env.RENDER || process.env.VERCEL_ENV) throw new Error("Explicit empty disposable database required.");
  const url = new URL(process.env.SHOP_DEMO_DIRECT_DATABASE_URL);
  if (url.pathname !== "/shop_public_demo_schema_reference")
    throw new Error("Use a new disposable database named shop_public_demo_schema_reference.");
  // Reuse the connection safety checks while permitting only the dedicated reference name.
  const guardUrl = new URL(url);
  guardUrl.pathname = "/shop_public_demo";
  directUrl(guardUrl.href, true);
  url.searchParams.delete("schema");
  const client = new Client({ connectionString: url.href });
  await client.connect();
  try {
    const pristine = "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945";
    await client.query("SET search_path TO pg_catalog; SET quote_all_identifiers TO off");
    const empty = await schemaSignature(client);
    if (empty !== pristine) throw new Error("Reference database must have a pristine schema.");
    await client.query(controlDdl);
    const result = { empty, control: await schemaSignature(client) };
    await client.query(historyDdl);
    result.history = await schemaSignature(client);
    result.migrations = {};
    for (const [name, { sql, checksum }] of migrations) {
      await client.query("SET search_path TO public, pg_catalog");
      await client.query(sql);
      await client.query("SET search_path TO pg_catalog");
      result.migrations[name] = { checksum, schema: await schemaSignature(client) };
    }
    console.log(JSON.stringify(result, null, 2));
  } finally { await client.end(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
