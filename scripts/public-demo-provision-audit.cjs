const { createHash } = require("node:crypto");
const { readdirSync, readFileSync, existsSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { isDeepStrictEqual } = require("node:util");
const catalog = require("./demo-catalog.cjs");
const examples = require("./public-demo-examples.json");
const hash = value => createHash("sha256").update(value).digest("hex");
const quote = value => '"' + value.replace(/"/g, '""') + '"';
const migrations = new Map(readdirSync("prisma/migrations", { withFileTypes: true })
  .filter(d => d.isDirectory()).sort((a, b) => a.name.localeCompare(b.name)).map(d => {
    const sql = readFileSync(join("prisma/migrations", d.name, "migration.sql"), "utf8");
    return [d.name, { checksum: hash(sql), sql }];
  }));
const tables = new Set(["_prisma_migrations", ...[...migrations.values()].flatMap(({ sql }) =>
  [...sql.matchAll(/CREATE TABLE "([^"]+)"/g)].map(m => m[1]))]);
async function fingerprint(client, url) {
  const { rows: [r] } = await client.query(`SELECT d.oid::text AS oid, d.datname,
    pg_catalog.pg_is_in_recovery() AS recovery FROM pg_catalog.pg_database d
    WHERE d.datname=current_database()`);
  if (!r || r.datname !== "shop_public_demo" || r.recovery) throw new Error("Unexpected demo database identity.");
  return hash([url.hostname.toLowerCase(), url.port || "5432", r.datname, r.oid].join("/"));
}
async function auditProvisioning(client, config) {
  const schemas = await client.query(`SELECT nspname FROM pg_catalog.pg_namespace
    WHERE nspname !~ '^pg_' AND nspname <> 'information_schema'`);
  if (schemas.rows.some(r => !["public", "shop_demo_control"].includes(r.nspname)))
    throw new Error("Unexpected demo database schema.");
  const objects = await client.query(`SELECT n.nspname AS schema, c.relname AS name, c.relkind AS kind,
    t.relname AS parent, i.indisprimary AS primary FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    LEFT JOIN pg_catalog.pg_index i ON i.indexrelid=c.oid
    LEFT JOIN pg_catalog.pg_class t ON t.oid=i.indrelid
    WHERE n.nspname IN ('public','shop_demo_control')`);
  const indexes = new Set([...migrations.values()].flatMap(({ sql }) =>
    [...sql.matchAll(/CREATE (?:UNIQUE )?INDEX "([^"]+)"/g)].map(m => m[1])));
  for (const o of objects.rows) {
    if (o.kind === "i" && !(o.primary && o.name === o.parent + "_pkey") && !indexes.has(o.name))
      throw new Error("Unexpected demo database index.");
    const allowed = o.schema === "public" ? tables.has(o.name) && o.kind === "r" ||
      o.kind === "i" && tables.has(o.parent) :
      o.name === "control" && o.kind === "r" || o.kind === "i" && o.parent === "control";
    if (!allowed) throw new Error("Unexpected demo database relation.");
  }
  const routines = await client.query(`SELECT n.nspname AS schema, p.proname AS name, p.prosrc AS body,
    p.prosecdef AS security_definer, p.proconfig AS settings FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','shop_demo_control')`);
  const expectedBody = [...migrations.values()].find(m => m.sql.includes("CREATE FUNCTION reject_financial_document_changes"))
    ?.sql.match(/CREATE FUNCTION reject_financial_document_changes[\s\S]*?AS \$\$([\s\S]*?)\$\$/)?.[1];
  if (routines.rows.some(r => r.schema !== "public" || r.name !== "reject_financial_document_changes" ||
      r.body !== expectedBody || r.security_definer || r.settings !== null))
    throw new Error("Unexpected demo database routine.");
  const types = await client.query(`SELECT n.nspname AS schema, t.typname AS name, t.typtype AS kind,
    t.typrelid AS relation FROM pg_catalog.pg_type t JOIN pg_catalog.pg_namespace n ON n.oid=t.typnamespace
    WHERE n.nspname IN ('public','shop_demo_control') AND t.typtype <> 'c' AND t.typelem=0
      AND t.typrelid=0`);
  const declaredTypes = new Set([...migrations.values()].flatMap(({ sql }) =>
    [...sql.matchAll(/CREATE TYPE "([^"]+)"/g)].map(m => m[1])));
  if (types.rows.some(r => r.schema !== "public" || !declaredTypes.has(r.name)))
    throw new Error("Unexpected demo database type.");
  const triggers = await client.query(`SELECT t.tgname AS name, c.relname AS relation, t.tgenabled AS enabled,
    p.proname AS function FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_proc p ON p.oid=t.tgfoid
    JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname IN ('public','shop_demo_control') AND NOT t.tgisinternal`);
  if (triggers.rows.some(r => r.name !== "financial_documents_immutable" ||
      r.relation !== "financial_documents" || r.function !== "reject_financial_document_changes" || r.enabled !== "O"))
    throw new Error("Unexpected demo database trigger.");
  const extras = await client.query(`SELECT
    EXISTS (SELECT 1 FROM pg_catalog.pg_operator o JOIN pg_catalog.pg_namespace n ON n.oid=o.oprnamespace WHERE n.nspname IN ('public','shop_demo_control')) OR
    EXISTS (SELECT 1 FROM pg_catalog.pg_collation o JOIN pg_catalog.pg_namespace n ON n.oid=o.collnamespace WHERE n.nspname IN ('public','shop_demo_control')) OR
    EXISTS (SELECT 1 FROM pg_catalog.pg_policy) OR EXISTS (SELECT 1 FROM pg_catalog.pg_foreign_server) OR
    EXISTS (SELECT 1 FROM pg_catalog.pg_event_trigger) OR EXISTS (SELECT 1 FROM pg_catalog.pg_publication) OR
    EXISTS (SELECT 1 FROM pg_catalog.pg_largeobject_metadata) AS unexpected`);
  if (extras.rows[0].unexpected) throw new Error("Unexpected demo database objects.");
  const extensions = await client.query("SELECT extname FROM pg_catalog.pg_extension WHERE extname <> 'plpgsql'");
  if (extensions.rows.length) throw new Error("Unexpected demo database extension.");
  const names = new Set(objects.rows.filter(o => o.schema === "public" && o.kind === "r").map(o => o.name));
  const control = objects.rows.some(o => o.schema === "shop_demo_control" && o.name === "control" && o.kind === "r");
  if (control) {
    const { rows } = await client.query("SELECT id, marker, examples FROM shop_demo_control.control");
    if (rows.length !== 1 || rows[0].id !== 1 || rows[0].marker !== "shop-public-demo-v1" ||
        rows[0].examples !== null && !isDeepStrictEqual(rows[0].examples, examples))
      throw new Error("Unexpected demo control records.");
  } else if (schemas.rows.some(r => r.nspname === "shop_demo_control") || names.size)
    throw new Error("Refusing an unmarked or incomplete database.");
  const expected = new Map();
  for (const [category, slug, description, entries] of catalog) {
    const categoryId = "demo8d1-cat-" + slug;
    expected.set(categoryId, { name: category, slug, description });
    for (const [index, [title, base, details, image]] of entries.entries()) {
      const productSlug = "demo-" + title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      const id = "demo8d1-" + productSlug;
      const imageUrl = /^[a-z0-9-]+$/.test(image) && existsSync(resolve("public/demo", image + ".webp")) ?
        "/demo/" + image + ".webp" : "/demo/image-unavailable.webp";
      expected.set(id, { title, slug: productSlug, description: details + " " + description, image_url: imageUrl,
        price_in_cents: base * 20, inventory_count: [18,32,11,24,4,8,16][index % 7],
        reserved_count: 0, category_id: categoryId, currency: "inr", sku: id, is_active: true, is_featured: index === 0 });
    }
  }
  if (names.size && !names.has("_prisma_migrations")) throw new Error("Missing demo migration history.");
  if (names.has("_prisma_migrations")) {
    const { rows: history } = await client.query("SELECT migration_name FROM public._prisma_migrations");
    const applied = new Set(history.map(r => r.migration_name));
    const ordered = [...migrations.keys()].sort();
    if (applied.size !== history.length || history.length > ordered.length ||
        ordered.slice(0, history.length).some(name => !applied.has(name)))
      throw new Error("Noncontiguous demo migration history.");
    const expectedTables = new Set(["_prisma_migrations", ...ordered.slice(0, history.length).flatMap(name =>
      [...migrations.get(name).sql.matchAll(/CREATE TABLE "([^"]+)"/g)].map(m => m[1]))]);
    if (names.size !== expectedTables.size || [...names].some(name => !expectedTables.has(name)))
      throw new Error("Demo schema does not match its migration history.");
  }
  const seeded = new Set(["_prisma_migrations", "categories", "products", "indian_commerce_settings",
    "product_tax_classifications", "inventory_movements"]);
  for (const name of names) {
    if (!seeded.has(name)) {
      const result = await client.query("SELECT 1 FROM public." + quote(name) + " LIMIT 1");
      if (result.rows.length) throw new Error("Unexpected operational records in " + name + ".");
      continue;
    }
    const { rows } = await client.query("SELECT * FROM public." + quote(name) + " LIMIT 1001");
    if (rows.length > 1000) throw new Error("Unexpected demo database records.");
    for (const r of rows) {
      let valid = false;
      if (name === "_prisma_migrations") {
        valid = migrations.get(r.migration_name)?.checksum === r.checksum && !!r.finished_at && !r.rolled_back_at;
      } else if (name === "categories" || name === "products") {
        const e = expected.get(r.id);
        valid = !!e && (name === "categories" ? r.id.startsWith("demo8d1-cat-") : !r.id.startsWith("demo8d1-cat-")) &&
          Object.entries(e).every(([k,v]) => r[k] === v);
      } else if (name === "indian_commerce_settings") {
        valid = r.id === "store" && r.revision === 1 && isDeepStrictEqual(JSON.parse(r.configuration), config);
      } else if (name === "product_tax_classifications") {
        const classification = JSON.parse(r.classification);
        valid = expected.has(r.product_id) && r.effective_from === "2025-01-01" && classification?.hsn === "0000" &&
          classification?.authority === "Synthetic demonstration only" &&
          ["TAXABLE"].includes(classification?.treatment) && [500,1200].includes(classification?.rateBps);
      } else if (name === "inventory_movements") {
        const e = expected.get(r.product_id);
        valid = !!e && r.id === "opening:" + r.product_id && r.type === "OPENING" &&
          r.available_delta === e.inventory_count && r.reserved_delta === 0 && r.reason === "Synthetic demo opening stock" &&
          r.actor_id === null && r.reference === null;
      }
      if (!valid) throw new Error("Unexpected or incomplete demo records in " + name + ".");
    }
  }
  return { marked: control };
}
module.exports = { fingerprint, auditProvisioning };
