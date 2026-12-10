import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "./prisma";

function canRetry(error: unknown, retryDuplicateAttempt: boolean) {
  if (!error || typeof error !== "object") return false;
  // SQLite busy errors can surface as raw P2010, an adapter timeout, or a
  // socket timeout. Only the established conflict codes below allow replay.
  if ("code" in error && (error.code === "P2034" || (retryDuplicateAttempt && error.code === "P2002"))) {
    return true;
  }
  // Prisma's PostgreSQL connector can wrap a deadlock or serialization SQLSTATE as an unknown request error.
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
      await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)));
    }
  }
}
