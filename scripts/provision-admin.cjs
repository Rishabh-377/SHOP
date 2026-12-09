const { PrismaClient } = require("../src/generated/prisma/client.ts");
const { createDatabaseAdapter } = require("./prisma-adapter.cjs");
const bcrypt = require("bcryptjs");
const { createInterface } = require("node:readline");
const { z } = require("zod");

async function main() {
  if (process.stdin.isTTY) {
    throw new Error("Supply a generated password through a secret manager pipe on stdin.");
  }

  const email = z.email().max(254).parse(process.argv[2]?.trim().toLowerCase());
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  let password;
  try {
    for await (const line of input) {
      password = line;
      break;
    }
  } finally {
    input.close();
  }
  if (typeof password !== "string" || password.length < 16 || Buffer.byteLength(password) > 72) {
    throw new Error("Supply a unique password with at least 16 characters and at most 72 bytes.");
  }

  const prisma = new PrismaClient({ adapter: createDatabaseAdapter(process.env.DATABASE_URL) });
  try {
    const passwordHash = await bcrypt.hash(password, 12);
    await prisma.user.create({ data: { email, passwordHash, role: "ADMIN", staffRole: "OWNER" } });
    console.log("Administrator created.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  if (error.code === "P2002") {
    console.error("Administrator creation refused because that identity already exists.");
  } else {
    console.error("Administrator creation failed. Check the email, password input and database configuration.");
  }
  process.exitCode = 1;
});
