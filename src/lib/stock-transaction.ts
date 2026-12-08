import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

export async function stockTransaction<T>(
  action: (tx: Prisma.TransactionClient) => Promise<T>,
  retryDuplicateAttempt = false,
) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(action, { isolationLevel: "Serializable" });
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
      if (attempt >= 2 || !(code === "P2034" || (retryDuplicateAttempt && code === "P2002"))) throw error;
      await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)));
    }
  }
}
