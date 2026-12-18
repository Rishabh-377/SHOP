// Catalog checks use effective privileges, including PUBLIC grants. No session-level
// read-only setting is treated as evidence of authorization.
async function auditReader(client) {
  const identity = await client.query(`SELECT current_database() AS db, current_user AS role,
    session_user AS login, pg_catalog.pg_is_in_recovery() AS recovery,
    pg_catalog.current_setting('statement_timeout') AS timeout,
    r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls AS elevated,
    EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members m WHERE m.member=r.oid) AS membership,
    EXISTS (SELECT 1 FROM pg_catalog.pg_database d WHERE d.datdba=r.oid) AS owns_database,
    pg_catalog.has_database_privilege(current_user,current_database(),'CREATE') OR
    pg_catalog.has_database_privilege(current_user,current_database(),'TEMP') AS database_write
    FROM pg_catalog.pg_roles r WHERE r.rolname=current_user`);
  const i = identity.rows[0];
  const timeout = /^(\d+)(ms|s)?$/.exec(i?.timeout ?? "");
  const timeoutMs = timeout ? Number(timeout[1]) * (timeout[2] === "s" ? 1000 : 1) : 0;
  if (!i || i.db !== "shop_public_demo" || i.role !== i.login || i.elevated || i.membership ||
      i.owns_database || i.database_write || i.recovery || timeoutMs <= 0 || timeoutMs > 5000) throw new Error("Unsafe demo runtime role.");
  const objects = await client.query(`WITH ns AS (
      SELECT oid, nspname, nspowner FROM pg_catalog.pg_namespace
      WHERE nspname !~ '^pg_' AND nspname <> 'information_schema'
    ) SELECT
      EXISTS (SELECT 1 FROM ns WHERE pg_catalog.pg_get_userbyid(nspowner)=current_user
        OR pg_catalog.has_schema_privilege(current_user,oid,'CREATE')) AS schema_write,
      EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN ns ON ns.oid=c.relnamespace
        WHERE c.relowner=(SELECT oid FROM pg_catalog.pg_roles WHERE rolname=current_user)
        OR (c.relkind IN ('r','p','v','m','f') AND (
          pg_catalog.has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR
          pg_catalog.has_any_column_privilege(current_user,c.oid,'INSERT,UPDATE,REFERENCES')))
        OR (c.relkind='S' AND pg_catalog.has_sequence_privilege(current_user,c.oid,'USAGE,UPDATE'))) AS relation_write,
      EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN ns ON ns.oid=c.relnamespace
        WHERE c.relkind IN ('r','p','v','m','f') AND
          (pg_catalog.has_table_privilege(current_user,c.oid,'SELECT') OR pg_catalog.has_any_column_privilege(current_user,c.oid,'SELECT'))
          AND NOT (ns.nspname='public' AND c.relname IN ('categories','products','coupons','indian_commerce_settings',
            'product_tax_classifications','merchant_settings','storefront_workspace','storefront_revisions')
            OR ns.nspname='shop_demo_control' AND c.relname='control')) AS excessive_read,
      EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN ns ON ns.oid=p.pronamespace
        WHERE p.proowner=(SELECT oid FROM pg_catalog.pg_roles WHERE rolname=current_user)
          OR pg_catalog.has_function_privilege(current_user,p.oid,'EXECUTE')) AS routine_access,
      EXISTS (SELECT 1 FROM pg_catalog.pg_type t JOIN ns ON ns.oid=t.typnamespace
        WHERE t.typowner=(SELECT oid FROM pg_catalog.pg_roles WHERE rolname=current_user)) AS type_ownership,
      EXISTS (SELECT 1 FROM pg_catalog.pg_largeobject_metadata l
        WHERE l.lomowner=(SELECT oid FROM pg_catalog.pg_roles WHERE rolname=current_user)
          OR EXISTS (SELECT 1 FROM pg_catalog.aclexplode(COALESCE(l.lomacl, pg_catalog.acldefault('L',l.lomowner))) a WHERE a.privilege_type='UPDATE' AND a.grantee IN (0,(SELECT oid FROM pg_catalog.pg_roles WHERE rolname=current_user)))) AS largeobject_write,
      EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
        WHERE n.nspname='pg_catalog' AND p.proname IN
          ('lo_create','lo_creat','lo_from_bytea','lo_import','lo_put','lo_unlink','lowrite','lo_truncate','lo_truncate64')
          AND pg_catalog.has_function_privilege(current_user,p.oid,'EXECUTE')) AS largeobject_function_write`);
  if (Object.values(objects.rows[0]).some(Boolean)) throw new Error("Unsafe demo runtime privileges.");
  const marker = await client.query("SELECT marker, examples FROM shop_demo_control.control WHERE id=1");
  if (marker.rows.length !== 1 || marker.rows[0].marker !== "shop-public-demo-v1" || !marker.rows[0].examples)
    throw new Error("Invalid demo database marker.");
  return true;
}
module.exports = { auditReader };
