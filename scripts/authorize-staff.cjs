const { closeSync, openSync, writeFileSync } = require("node:fs");
const { dirname, isAbsolute } = require("node:path");
const { lstatSync } = require("node:fs");
const { z } = require("zod");
const { PrismaClient } = require("../src/generated/prisma/client.ts");
const { createDatabaseAdapter } = require("./prisma-adapter.cjs");
const { authorizeStaff } = require("./staff-activation.cjs");

async function main() {
  const [email, output, option] = process.argv.slice(2);
  const entered = z.email().max(254).parse(email?.trim().toLowerCase());
  if (!output || !isAbsolute(output) || (option !== undefined && option !== "--verified-recovery") || !process.env.DATABASE_URL) {
    throw new Error("Expected a target identity, absolute protected output path and explicit database configuration");
  }
  const directory = lstatSync(dirname(output));
  if (!directory.isDirectory() || directory.uid !== process.getuid?.() || (directory.mode & 0o077)) {
    throw new Error("Use a private operator-controlled output directory");
  }
  const target = openSync(output, "wx", 0o600);
  const prisma = new PrismaClient({ adapter: createDatabaseAdapter(process.env.DATABASE_URL) });
  try {
    const staff = await prisma.user.findUnique({ where: { email: entered }, select: {
      id: true, staffRole: true, staffVersion: true, staffDisabledAt: true, role: true,
    } });
    if (!staff || staff.role !== "ADMIN" || !staff.staffRole || staff.staffDisabledAt) throw new Error("Staff account unavailable");
    const token = await authorizeStaff(prisma, staff, option === "--verified-recovery");
    writeFileSync(target, token + "\n");
    console.log("Activation written to the protected output file. It expires in 15 minutes.");
  } finally {
    closeSync(target);
    await prisma.$disconnect();
  }
}

main().catch(() => {
  console.error("Activation failed. Verify the staff account, target database, output path and operator authorization.");
  process.exitCode = 1;
});
