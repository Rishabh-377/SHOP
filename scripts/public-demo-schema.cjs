const { createHash } = require("node:crypto");

const controlDdl = `CREATE SCHEMA shop_demo_control;
CREATE TABLE shop_demo_control.control (id integer PRIMARY KEY, marker text NOT NULL, examples jsonb)`;
const historyDdl = `CREATE TABLE public._prisma_migrations (
  id varchar(36) PRIMARY KEY, checksum varchar(64) NOT NULL, finished_at timestamptz,
  migration_name varchar(255) NOT NULL, logs text, rolled_back_at timestamptz,
  started_at timestamptz NOT NULL DEFAULT now(), applied_steps_count integer NOT NULL DEFAULT 0
)`;

// PostgreSQL 17 catalog signatures exclude OIDs, row data, and role-specific grants.
async function schemaSignature(client) {
  const { rows } = await client.query(`
    WITH relations AS (
      SELECT c.*, n.nspname FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE c.oid >= 16384 AND n.nspname !~ '^pg_toast'
    ), object_ids AS (
      SELECT classid, objid FROM pg_catalog.pg_depend WHERE objid >= 16384
      UNION
      SELECT classid, objid FROM pg_catalog.pg_shdepend
       WHERE dbid=(SELECT oid FROM pg_catalog.pg_database WHERE datname=current_database()) AND objid >= 16384
    )
    SELECT 'namespace' AS kind, to_jsonb(nspname::text) AS definition
      FROM pg_catalog.pg_namespace WHERE oid >= 16384 AND nspname <> 'public' AND nspname !~ '^pg_toast_temp_'
    UNION ALL
    SELECT 'relation', jsonb_build_array(nspname, relname, relkind, relpersistence, relrowsecurity,
      relforcerowsecurity, relreplident, reloptions, pg_catalog.pg_get_partkeydef(oid))
      FROM relations
    UNION ALL
    SELECT 'column', jsonb_build_array(r.nspname, r.relname, a.attnum, a.attname,
      pg_catalog.format_type(a.atttypid,a.atttypmod), nc.nspname, co.collname, a.attnotnull,
      a.attidentity, a.attgenerated, a.attisdropped, pg_catalog.pg_get_expr(d.adbin,d.adrelid))
      FROM relations r JOIN pg_catalog.pg_attribute a ON a.attrelid=r.oid AND a.attnum>0
      LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
      LEFT JOIN pg_catalog.pg_collation co ON co.oid=a.attcollation
      LEFT JOIN pg_catalog.pg_namespace nc ON nc.oid=co.collnamespace
      WHERE r.relkind IN ('r','p','v','m','f','c')
    UNION ALL
    SELECT 'constraint', jsonb_build_array(r.nspname, r.relname, c.conname, c.convalidated, pg_catalog.pg_get_constraintdef(c.oid))
      FROM pg_catalog.pg_constraint c JOIN relations r ON c.conrelid=r.oid
    UNION ALL
    SELECT 'index', jsonb_build_array(r.nspname, r.relname, i.indisvalid, i.indisready, pg_catalog.pg_get_indexdef(i.indexrelid))
      FROM pg_catalog.pg_index i JOIN relations r ON i.indexrelid=r.oid
    UNION ALL
    SELECT 'trigger', jsonb_build_array(r.nspname, r.relname, t.tgenabled, pg_catalog.pg_get_triggerdef(t.oid))
      FROM pg_catalog.pg_trigger t JOIN relations r ON t.tgrelid=r.oid WHERE NOT t.tgisinternal
    UNION ALL
    SELECT 'constraint-trigger', jsonb_build_array(r.nspname, r.relname, c.conname, t.tgtype, t.tgenabled,
      t.tgfoid::regproc::text, t.tgdeferrable, t.tginitdeferred)
      FROM pg_catalog.pg_trigger t JOIN relations r ON t.tgrelid=r.oid
      JOIN pg_catalog.pg_constraint c ON c.oid=t.tgconstraint WHERE t.tgisinternal
    UNION ALL
    SELECT 'routine', to_jsonb(pg_catalog.pg_get_functiondef(p.oid))
      FROM pg_catalog.pg_proc p WHERE p.oid >= 16384 AND p.prokind <> 'a'
    UNION ALL
    SELECT 'dependency', jsonb_build_array(o.type,o.schema,o.identity)
      FROM object_ids d CROSS JOIN LATERAL pg_catalog.pg_identify_object(d.classid,d.objid,0) o
      WHERE d.classid NOT IN ('pg_catalog.pg_attrdef'::regclass,'pg_catalog.pg_namespace'::regclass)
        AND NOT (d.classid='pg_catalog.pg_trigger'::regclass AND
          EXISTS (SELECT 1 FROM pg_catalog.pg_trigger t WHERE t.oid=d.objid AND t.tgisinternal))
        AND NOT (d.classid IN ('pg_catalog.pg_class'::regclass,'pg_catalog.pg_type'::regclass)
          AND COALESCE(o.schema LIKE 'pg_toast%',false))
    UNION ALL
    SELECT 'database-object', 'null'::jsonb WHERE
      current_setting('server_version_num')::integer / 10000 <> 17 OR
      NOT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname='public') OR
      EXISTS (SELECT 1 FROM pg_catalog.pg_publication) OR
      EXISTS (SELECT 1 FROM pg_catalog.pg_event_trigger) OR
      EXISTS (SELECT 1 FROM pg_catalog.pg_foreign_server) OR
      EXISTS (SELECT 1 FROM pg_catalog.pg_foreign_data_wrapper) OR
      EXISTS (SELECT 1 FROM pg_catalog.pg_extension WHERE extname <> 'plpgsql')
    UNION ALL
    SELECT 'large-object', 'null'::jsonb FROM pg_catalog.pg_largeobject_metadata LIMIT 20001`);
  if (rows.length > 20000) throw new Error("Unexpected demo database object count.");
  return createHash("sha256").update(JSON.stringify(rows.map(row => JSON.stringify(row)).sort())).digest("hex");
}

module.exports = { controlDdl, historyDdl, schemaSignature };
