const { createHash, randomBytes } = require("node:crypto");

async function authorizeStaff(prisma, user, reset = false) {
  const token = randomBytes(32).toString("base64url");
  return prisma.$transaction(async tx => {
    const locked = await tx.user.updateMany({
      where: { id: user.id, role: "ADMIN", staffRole: user.staffRole, staffVersion: user.staffVersion, staffDisabledAt: null },
      data: { staffVersion: { increment: reset ? 1 : 0 } },
    });
    if (locked.count !== 1) throw new Error("Staff state changed");
    const enrolled = await tx.staffAuthenticator.findUnique({ where: { userId: user.id } });
    if (enrolled && !reset) throw new Error("Staff already enrolled");
    if (reset) {
      await tx.staffSession.deleteMany({ where: { userId: user.id } });
      await tx.staffAuthenticator.deleteMany({ where: { userId: user.id } });
      await tx.staffRecoveryCode.deleteMany({ where: { userId: user.id } });
    }
    await tx.staffChallenge.deleteMany({ where: { userId: user.id } });
    await tx.staffChallenge.create({ data: {
      userId: user.id, version: user.staffVersion + (reset ? 1 : 0), purpose: "ISSUED", returnTo: "/admin",
      digest: createHash("sha256").update(JSON.stringify(["shop", "activation", token])).digest("hex"),
      expiresAt: new Date(Date.now() + 15 * 60_000),
    } });
    await tx.auditLog.create({ data: { targetId: user.id, action: reset ? "STAFF_OPERATOR_RECOVERY" : "STAFF_OPERATOR_ACTIVATION" } });
    return token;
  }, { isolationLevel: "Serializable" });
}

module.exports = { authorizeStaff };
