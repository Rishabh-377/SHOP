const { chmodSync, existsSync, linkSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { dirname, join, resolve } = require("node:path");
const { backup, DatabaseSync } = require("node:sqlite");

const root = resolve(__dirname, "..");
const target = join(root, "prisma", "dev.db");

function milestones(db) {
  const table = (name) => !!db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?").get(name);
  const column = (table, name) => !!db.prepare("SELECT 1 FROM pragma_table_info(?) WHERE name = ?").get(table, name);
  const index = (name) => !!db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'index' AND name = ?").get(name);
  if (!table("products") || !table("users") || !table("orders")) throw new Error("Expected an initialized SHOP database.");
  const pricing = [table("checkout_attempts"), table("payment_reconciliations"), index("checkout_attempts_payment_intent_id_key")];
  const stock = [column("products", "reserved_count"), table("stock_reservations"),
    ...["cleanup_after", "cleanup_error", "reservation_expires_at"].map((name) => column("checkout_attempts", name)),
    ...["stock_reservations_product_id_status_idx", "stock_reservations_status_expires_at_idx",
      "checkout_attempts_status_reservation_expires_at_cleanup_after_idx"].map(index)];
  if ([pricing, stock].some((bits) => bits.some(Boolean) && !bits.every(Boolean)) || (stock[0] && !pricing[0])) {
    throw new Error("Partial checkout migration detected. Inspect the schema and recover from a verified backup before continuing.");
  }
  if (stock[0]) {
    const definition = db.prepare("SELECT sql FROM sqlite_schema WHERE name = ?").get("products").sql;
    const reservation = db.prepare("SELECT sql FROM sqlite_schema WHERE name = ?").get("stock_reservations").sql;
    if (!definition.includes("2147483647") || !reservation.includes("stock_reservation_valid")) {
      throw new Error("Stock constraints are missing. Inspect the schema before using this database.");
    }
  }
  return { pricing: pricing[0], stock: stock[0] };
}

function integrity(db) {
  if (db.prepare("PRAGMA integrity_check").all().some((row) => row.integrity_check !== "ok") ||
      db.prepare("PRAGMA foreign_key_check").all().length) {
    throw new Error("Database integrity or referential integrity check failed.");
  }
}

function applyCheckoutMigrations(db) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const locked = milestones(db);
    if (!locked.pricing) db.exec(readFileSync(join(root, "prisma", "checkout_financial_integrity_sqlite.sql"), "utf8"));
    if (!locked.stock) {
      const sql = readFileSync(join(root, "prisma", "stock_reservations_sqlite.sql"), "utf8");
      const transaction = /^PRAGMA foreign_keys=ON;\s*BEGIN;([\s\S]*)COMMIT;\s*$/.exec(sql);
      if (!transaction) throw new Error("Unexpected stock migration format.");
      db.exec(transaction[1]);
    }
    milestones(db);
    integrity(db);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function identityState(db) {
  const exists = (name) => !!db.prepare("SELECT 1 FROM sqlite_schema WHERE name = ?").get(name);
  const parts = [!!db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'email_verified_at'").get(),
    ...["identity_tokens", "request_limits", "identity_tokens_user_id_purpose_key",
      "identity_tokens_expires_at_idx", "request_limits_expires_at_idx", "guest_recovery_tokens",
      "guest_recovery_tokens_order_id_key", "guest_recovery_tokens_expires_at_idx"].map(exists)];
  if (parts.some(Boolean) && !parts.every(Boolean)) throw new Error("Partial identity migration. Review this database before startup.");
  return { tables: parts.every(Boolean), index: exists("users_email_casefold_key") };
}

function applyIdentityMigration(db) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const current = identityState(db);
    if (!current.tables) db.exec(readFileSync(join(root, "prisma", "customer_identity_sqlite.sql"), "utf8"));
    else if (!current.index) db.exec('CREATE UNIQUE INDEX "users_email_casefold_key" ON "users"(lower("email"))');
    integrity(db);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

const commerceMigrations = [
  ["privileged_authentication_sqlite.sql", ["staff_authenticators", "staff_recovery_codes", "staff_challenges", "staff_sessions",
    "staff_recovery_codes_user_id_idx", "staff_challenges_user_id_purpose_idx", "staff_challenges_expires_at_idx",
    "staff_sessions_digest_key", "staff_sessions_user_id_revoked_at_idx", "staff_sessions_expires_at_idx"]],
  ["refunds_sqlite.sql", ["refunds", "refund_exceptions", "refunds_provider_refund_id_key",
    "refunds_request_key_key", "refunds_order_id_status_idx", "refunds_source_status_retry_after_idx"]],
  ["returns_sqlite.sql", ["return_requests", "return_items", "return_events", "return_restocks",
    "return_requests_request_key_key", "return_items_return_id_order_item_id_key"], "delivered_at"],
  ["fulfillment_sqlite.sql", ["fulfillment_events", "reconciliation_reviews", "reconciliation_review_events",
    "reconciliation_reviews_kind_evidence_id_key"]],
  ["operations_sqlite.sql", ["operational_heartbeats"]],
  ["staff_sqlite.sql", [], ["users", "staff_role", "staff_version", "staff_disabled_at", "staff_must_change_password"]],
  ["inventory_ledger_sqlite.sql", ["inventory_movements", "inventory_movements_product_id_created_at_idx"], ["products", "low_stock_threshold"]],
  ["merchant_settings_sqlite.sql", ["merchant_settings"], ["merchant_settings", "low_stock_default", "reporting_offset_minutes"]],
  ["staff_replacement_origin_sqlite.sql", ["staff_challenges_origin_session_id_idx"], ["staff_challenges", "origin_session_id"]],
  ["indian_currency_sqlite.sql", [], [["products", "currency"], ["coupons", "currency"], ["orders", "currency", "tax_amount", "financial_snapshot"], ["addresses", "phone", "locality", "landmark"]]],
  ["indian_configuration_sqlite.sql", ["indian_commerce_settings", "product_tax_classifications"]],
  ["indian_documents_sqlite.sql", ["financial_document_sequences", "financial_documents", "financial_documents_financial_year_number_key"]],
  ["payment_provider_sqlite.sql", ["provider_checkouts", "provider_payment_issues", "provider_webhook_events", "provider_checkouts_provider_payment_id_key", "refunds_razorpay_idempotency_key_key"], [["refunds", "razorpay_payment_id", "razorpay_idempotency_key"], ["provider_checkouts", "observed_payment_state"]]],
  ["payment_recovery_sqlite.sql", ["provider_checkout_poll_due_idx"], [
    ["provider_checkouts", "poll_last_at", "poll_next_at", "poll_lease_until", "poll_stopped_at", "poll_failures", "poll_last_error"],
    ["provider_payment_issues", "resolution_actor", "resolution_reason", "resolution_evidence"],
  ]],
  ["storefront_brand_sqlite.sql", ["storefront_revisions", "storefront_workspace", "storefront_assets", "storefront_revisions_created_at_idx"]],
];

function commerceState(db, names, orderColumn) {
  const exists = db.prepare("SELECT 1 FROM sqlite_schema WHERE name = ?");
  const parts = names.map(name => Boolean(exists.get(name)));
  if (orderColumn) {
    const groups = Array.isArray(orderColumn[0]) ? orderColumn : [Array.isArray(orderColumn) ? orderColumn : ["orders", orderColumn]];
    const columnExists = db.prepare("SELECT 1 FROM pragma_table_info(?) WHERE name = ?");
    for (const [table, ...columns] of groups) parts.push(...columns.map(column => Boolean(columnExists.get(table, column))));
  }
  if (parts.some(Boolean) && !parts.every(Boolean)) throw new Error("Partial commerce migration. Review the verified backup before startup.");
  return parts.every(Boolean);
}

function applyCommerceMigrations(db) {
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const [file, names, orderColumn] of commerceMigrations) {
      if (!commerceState(db, names, orderColumn)) db.exec(readFileSync(join(root, "prisma", file), "utf8"));
    }
    // Prisma db push fixtures have the tables and indexes but do not install SQL triggers.
    if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='financial_documents_no_update'").get()) {
      db.exec("CREATE TRIGGER financial_documents_no_update BEFORE UPDATE ON financial_documents BEGIN SELECT RAISE(ABORT, 'Issued financial documents are immutable'); END;");
    }
    if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='financial_documents_no_delete'").get()) {
      db.exec("CREATE TRIGGER financial_documents_no_delete BEFORE DELETE ON financial_documents BEGIN SELECT RAISE(ABORT, 'Issued financial documents are immutable'); END;");
    }
    integrity(db);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function initializeDevelopmentDatabase(file) {
  // Publish the verified file with an atomic hard link. Unlike rename, link
  // refuses to overwrite an existing file or symlink, including a racing init.
  const directory = mkdtempSync(join(dirname(file), ".shop-db-init-"));
  const scratch = join(directory, "dev.db");
  try {
    const db = new DatabaseSync(scratch);
    try {
      chmodSync(scratch, 0o600);
      db.exec("PRAGMA foreign_keys=ON");
      db.exec(readFileSync(join(root, "prisma", "initial_sqlite.sql"), "utf8"));
      applyCheckoutMigrations(db);
      applyIdentityMigration(db);
      applyCommerceMigrations(db);
      integrity(db);
    } finally { db.close(); }
    linkSync(scratch, file);
  } finally { rmSync(directory, { recursive: true, force: true }); }
}

async function main() {
  const action = process.argv[2];
  if (action === "init") {
    if (realpathSync(dirname(target)) !== join(realpathSync(root), "prisma")) throw new Error("Expected a local prisma directory.");
    initializeDevelopmentDatabase(target);
    console.log("Initialized a new private local SQLite database.");
    return;
  }
  if (!["check", "upgrade"].includes(action)) throw new Error("Use npm run db:init, db:check or db:upgrade.");
  if (!existsSync(target) || !lstatSync(target).isFile() || realpathSync(target) !== join(realpathSync(root), "prisma", "dev.db")) {
    throw new Error("Expected prisma/dev.db as a regular local database. Initialize a fresh development database with npm run db:init.");
  }
  const db = new DatabaseSync(target, { readOnly: action === "check" });
  try {
    db.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;");
    const current = milestones(db);
    const identity = identityState(db);
    if (current.stock && identity.tables && identity.index && commerceMigrations.every(([, names, orderColumn]) => commerceState(db, names, orderColumn))) {
      integrity(db);
      console.log("Local SQLite commerce schema and integrity checks passed.");
      return;
    }
    if (action === "check") throw new Error("Local SQLite is missing checkout, identity or commerce migrations. Stop the dev server and run npm run db:upgrade.");
    const directory = mkdtempSync(join(tmpdir(), "shop-db-backup-"));
    chmodSync(directory, 0o700);
    const file = join(directory, "dev.db");
    await backup(db, file);
    chmodSync(file, 0o600);
    const copy = new DatabaseSync(file, { readOnly: true });
    try { integrity(copy); } finally { copy.close(); }
    console.log(`Verified pre-upgrade backup: ${file}`);

    if (!current.stock) applyCheckoutMigrations(db);
    applyIdentityMigration(db);
    applyCommerceMigrations(db);
    console.log("Local SQLite migrations applied.");
  } finally {
    db.close();
  }
}

module.exports = { initializeDevelopmentDatabase, applyCheckoutMigrations, milestones, applyIdentityMigration, applyCommerceMigrations };

if (require.main === module) main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
