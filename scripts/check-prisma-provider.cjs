function assertGeneratedProvider(PrismaClient, provider) {
  // Prisma validates the adapter/provider in its constructor. The probe has
  // no database URL and cannot open a connection.
  new PrismaClient({ adapter: { provider, adapterName: "shop-provider-probe", connect() {
    throw new Error("Provider probe cannot connect");
  } } });
}

if (require.main === module) {
  try {
    const { PrismaClient } = require("../src/generated/prisma/client.ts");
    assertGeneratedProvider(PrismaClient, process.argv[2]);
  } catch {
    console.error("Generated Prisma client is missing or for the wrong provider. Regenerate it with the intended Prisma config.");
    process.exitCode = 1;
  }
}

module.exports = { assertGeneratedProvider };
