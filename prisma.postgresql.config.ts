import { defineConfig } from "prisma/config";

const url = process.env.DATABASE_URL;
if (url && !/^postgres(?:ql)?:\/\//.test(url)) throw new Error("PostgreSQL Prisma commands require a PostgreSQL database URL.");

export default defineConfig({
  schema: "prisma/schema.postgresql.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url },
});
