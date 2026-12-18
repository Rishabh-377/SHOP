import { PrismaClient } from "@/generated/prisma/client";
import { createDatabaseAdapter } from "../../scripts/prisma-adapter.cjs";

import { bundledPublicDemo } from "../../scripts/public-demo-config.cjs";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma = bundledPublicDemo() ? new Proxy({} as PrismaClient, {
  get() { throw new Error("Database access is disabled for the bundled demo."); },
}) :
  globalForPrisma.prisma ??
  new PrismaClient({
    adapter: createDatabaseAdapter(process.env.DATABASE_URL ?? "file:./dev.db"),
    // Runtime callers handle errors. Prisma's raw errors may include query inputs.
    log: process.env.NODE_ENV === "development" ? ["warn"] : [],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
