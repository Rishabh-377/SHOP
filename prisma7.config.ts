import { defineConfig } from "prisma/config";
import { resolve } from "node:path";

const supplied = process.env.DATABASE_URL;
if (supplied && !supplied.startsWith("file:")) throw new Error("SQLite Prisma commands require a file: database URL.");
const url = supplied && supplied !== "file::memory:" && !supplied.startsWith("file:/")
  ? `file:${resolve("prisma", supplied.slice(5))}` : supplied;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { seed: "node scripts/seed-commercial-demo.cjs" },
  datasource: { url },
});
