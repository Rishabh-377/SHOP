import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "./prisma";

function canRetry(error: unknown, retryDuplicateAttempt: boolean) {
  if (!error || typeof error !== "object") return false;
  // SQLite busy errors can surface as raw P2010, an adapter timeout, or a
  // socket timeout. Only the established conflict codes below allow replay.
  if ("code" in error && (error.code === "P2034" || (retryDuplicateAttempt && error.code === "P2002"))) {
    return true;
  }
  // Parameterized PostgreSQL SQL can report a server-confirmed transaction abort as P2010.
  if (error instanceof Error && "code" in error && error.code === "P2010" &&
      /Raw query failed\. Code: `(?:40001|40P01)`\. Message: `(?:could not serialize access|deadlock detected)/.test(error.message)) return true;
  // Prisma 7 can surface a confirmed PostgreSQL abort directly from COMMIT.
  if (error instanceof Error && error.name === "DriverAdapterError" && error.cause &&
      typeof error.cause === "object" && "kind" in error.cause && error.cause.kind === "TransactionWriteConflict" &&
      "originalCode" in error.cause && ["40001", "40P01"].includes(String(error.cause.originalCode))) return true;
  // The connector can also wrap these SQLSTATEs as an unknown request error.
  return error instanceof Error && error.name === "PrismaClientUnknownRequestError" &&
    /PostgresError \{ code: "(?:40P01|40001)"/.test(error.message);
}

export async function stockTransaction<T>(
  action: (tx: Prisma.TransactionClient) => Promise<T>,
  retryDuplicateAttempt = false,
) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(action, { isolationLevel: "Serializable" });
    } catch (error) {
      if (attempt >= 2 || !canRetry(error, retryDuplicateAttempt)) throw error;
      // Stagger transactions aborted together so they do not immediately contend for the same locks.
      const delay = 25 * (attempt + 1) + Math.floor(Math.random() * 25);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}
