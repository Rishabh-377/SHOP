const { createHash } = require("node:crypto");
const { readdirSync, readFileSync, existsSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { isDeepStrictEqual } = require("node:util");
const catalog = require("./demo-catalog.cjs");
const { schemaSignature } = require("./public-demo-schema.cjs");
const examples = require("./public-demo-examples.json");
const hash = value => createHash("sha256").update(value).digest("hex");
const quote = value => '"' + value.replace(/"/g, '""') + '"';
const migrations = new Map(readdirSync("prisma/migrations", { withFileTypes: true })
  .filter(d => d.isDirectory()).sort((a, b) => a.name.localeCompare(b.name)).map(d => {
    const sql = readFileSync(join("prisma/migrations", d.name, "migration.sql"), "utf8");
    return [d.name, { checksum: hash(sql), sql }];
  }));
async function fingerprint(client, url) {
  const { rows: [r] } = await client.query(`SELECT d.oid::text AS oid, d.datname,
    pg_catalog.pg_is_in_recovery() AS recovery FROM pg_catalog.pg_database d
    WHERE d.datname=current_database()`);
  if (!r || r.datname !== "shop_public_demo" || r.recovery) throw new Error("Unexpected demo database identity.");
  return hash([url.hostname.toLowerCase(), url.port || "5432", r.datname, r.oid].join("/"));
}
async function auditProvisioning(client, config) {
  const manifest = require("./public-demo-schema-manifest.json");
  const signature = await schemaSignature(client);
  if (signature === manifest.empty) return { marked: false };
  const applied = Object.entries(manifest.migrations).find(([, entry]) => entry.schema === signature);
  const hasHistory = Boolean(applied) || signature === manifest.history;
  if (!hasHistory && signature !== manifest.control)
    throw new Error("Unexpected demo database objects or schema drift.");
  const expectedMigrations = [...migrations.keys()].slice(0,
    applied ? [...migrations.keys()].indexOf(applied[0]) + 1 : 0);
  for (const name of expectedMigrations) {
    if (manifest.migrations[name]?.checksum !== migrations.get(name).checksum)
      throw new Error("Demo schema manifest does not match migration files.");
  }
  if (hasHistory) {
    const { rows } = await client.query(`SELECT migration_name, checksum, finished_at, rolled_back_at
      FROM public._prisma_migrations LIMIT 1001`);
    const history = new Map(rows.map(r => [r.migration_name, r]));
    if (rows.length !== expectedMigrations.length || history.size !== rows.length ||
        expectedMigrations.some(name => {
          const row = history.get(name);
          return !row || row.checksum !== migrations.get(name).checksum || !row.finished_at || row.rolled_back_at;
        })) throw new Error("Demo migration history does not match its schema.");
  }
  const { rows: controls } = await client.query("SELECT id, marker, examples FROM shop_demo_control.control LIMIT 2");
  if (controls.length !== 1 || controls[0].id !== 1 || controls[0].marker !== "shop-public-demo-v1" ||
      controls[0].examples !== null && !isDeepStrictEqual(controls[0].examples, examples))
    throw new Error("Unexpected demo control records.");
  const complete = controls[0].examples !== null;
  if (complete && expectedMigrations.length !== migrations.size)
    throw new Error("Completed demo marker does not match migration history.");
  const { rows: relations } = await client.query(`SELECT c.relname FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind='r' AND c.relname <> '_prisma_migrations'`);
  const names = relations.map(r => r.relname);
  const expected = new Map();
  const taxes = new Map();
  for (const [category, slug, description, entries] of catalog) {
    const categoryId = "demo8d1-cat-" + slug;
    expected.set(categoryId, { name: category, slug, description, image_url: null });
    for (const [index, [title, base, details, image]] of entries.entries()) {
      const productSlug = "demo-" + title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      const id = "demo8d1-" + productSlug;
      const imageUrl = /^[a-z0-9-]+$/.test(image) && existsSync(resolve("public/demo", image + ".webp")) ?
        "/demo/" + image + ".webp" : "/demo/image-unavailable.webp";
      expected.set(id, { title, slug: productSlug, description: details + " " + description, image_url: imageUrl,
        price_in_cents: base * 20, inventory_count: [18,32,11,24,4,8,16][index % 7],
        compare_at_cents: null, low_stock_threshold: null, gallery_urls: null, specifications: null,
        reserved_count: 0, category_id: categoryId, currency: "inr", sku: id, is_active: true, is_featured: index === 0 });
      taxes.set(id, { hsn: "0000", treatment: "TAXABLE", rateBps: index < 4 ? 500 : 1200,
        effectiveFrom: "2025-01-01", authority: "Synthetic demonstration only" });
    }
  }
  const expectedCounts = new Map([
    ["categories", expected.size - taxes.size], ["products", taxes.size], ["indian_commerce_settings", 1],
    ["product_tax_classifications", taxes.size], ["inventory_movements", taxes.size],
  ]);
  for (const name of names) {
    if (!expectedCounts.has(name)) {
      const result = await client.query("SELECT 1 FROM public." + quote(name) + " LIMIT 1");
      if (result.rows.length) throw new Error("Unexpected operational records in " + name + ".");
      continue;
    }
    const { rows } = await client.query("SELECT * FROM public." + quote(name) + " LIMIT 1001");
    if (complete && rows.length !== expectedCounts.get(name)) throw new Error("Missing synthetic records in " + name + ".");
    if (rows.length > 1000) throw new Error("Unexpected demo database records.");
    for (const r of rows) {
      let valid = false;
      if (name === "categories" || name === "products") {
        const e = expected.get(r.id);
        valid = !!e && taxes.has(r.id) === (name === "products") &&
          Object.entries(e).every(([k,v]) => r[k] === v);
      } else if (name === "indian_commerce_settings") {
        valid = r.id === "store" && r.revision === 1 && isDeepStrictEqual(JSON.parse(r.configuration), config);
      } else if (name === "product_tax_classifications") {
        valid = taxes.has(r.product_id) && r.effective_from === "2025-01-01" &&
          isDeepStrictEqual(JSON.parse(r.classification), taxes.get(r.product_id));
      } else if (name === "inventory_movements") {
        const e = expected.get(r.product_id);
        valid = !!e && taxes.has(r.product_id) && r.id === "opening:" + r.product_id && r.type === "OPENING" &&
          r.available_delta === e.inventory_count && r.reserved_delta === 0 && r.reason === "Synthetic demo opening stock" &&
          r.actor_id === null && r.reference === null;
      }
      if (!valid) throw new Error("Unexpected or incomplete demo records in " + name + ".");
    }
  }
  return { marked: true };
}
module.exports = { fingerprint, auditProvisioning, migrations };
