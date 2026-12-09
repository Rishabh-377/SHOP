import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";

const { applyCheckoutMigrations, milestones } = createRequire(import.meta.url)("../../scripts/dev-database.cjs");

it("upgrades a legacy SQLite catalog without replacing its records or weakening stock checks", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`
      PRAGMA foreign_keys=ON;
      CREATE TABLE users(id TEXT PRIMARY KEY);
      CREATE TABLE orders(id TEXT PRIMARY KEY);
      CREATE TABLE products(id TEXT PRIMARY KEY, inventory_count INTEGER NOT NULL);
      INSERT INTO users VALUES ('customer');
      INSERT INTO orders VALUES ('legacy-order');
      INSERT INTO products VALUES ('legacy-stock', 7);
    `);
    expect(milestones(db)).toEqual({ pricing: false, stock: false });
    applyCheckoutMigrations(db);
    applyCheckoutMigrations(db);
    expect(milestones(db)).toEqual({ pricing: true, stock: true });
    expect(db.prepare("SELECT * FROM products").get()).toEqual({
      id: "legacy-stock", inventory_count: 7, reserved_count: 0,
    });
    expect(db.prepare("SELECT id FROM orders").get()).toEqual({ id: "legacy-order" });
    expect(() => db.exec("UPDATE products SET reserved_count = -1")).toThrow(/CHECK constraint/);
  } finally { db.close(); }
});
