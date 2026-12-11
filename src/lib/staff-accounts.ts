import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "./prisma";
import { staffRoles } from "./staff-permissions";
import { issueActivation, type FreshGuard } from "./staff-security";
import { stockTransaction } from "./stock-transaction";

export const staffPassword = z.string().min(16).refine(value => !bcrypt.truncates(value));
const staffFields = { id: z.string().min(1).max(128) };
export const staffChange = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("CREATE"), email: z.email().trim().toLowerCase().max(254),
    name: z.string().trim().min(2).max(100), role: z.enum(staffRoles), temporaryPassword: staffPassword }),
  z.object({ operation: z.literal("ROLE"), ...staffFields, role: z.enum(staffRoles) }),
  z.object({ operation: z.enum(["DISABLE", "ENABLE", "REVOKE", "RECOVER"]), ...staffFields }),
]);

function activeOwner(id: string, version: number) {
  return { id, role: "ADMIN", staffRole: "OWNER", staffDisabledAt: null, staffMustChangePassword: false, staffVersion: version };
}

export async function changeStaff(actor: { userId: string; version: number }, currentPassword: string, raw: unknown, guard: FreshGuard, activation?: string) {
  const change = staffChange.safeParse(raw);
  if (!change.success || !currentPassword || bcrypt.truncates(currentPassword)) return false;
  const owner = await prisma.user.findFirst({ where: activeOwner(actor.userId, actor.version), select: { passwordHash: true } });
  if (!owner || !await bcrypt.compare(currentPassword, owner.passwordHash)) return false;
  const data = change.data;
  const hash = data.operation === "CREATE" ? await bcrypt.hash(data.temporaryPassword, 12) : null;
  return stockTransaction(async tx => {
    if (!await guard(tx)) return false;
    if (!await tx.user.findFirst({ where: activeOwner(actor.userId, actor.version), select: { id: true } })) return false;
    let targetId: string;
    if (data.operation === "CREATE") {
      const staff = await tx.user.create({ data: { email: data.email, name: data.name, role: "ADMIN",
        staffRole: data.role, staffMustChangePassword: true, passwordHash: hash! }, select: { id: true } });
      targetId = staff.id;
      if (activation) await issueActivation(tx, { userId: targetId, version: 0 }, activation);
    } else {
      const target = await tx.user.findFirst({ where: { id: data.id, role: "ADMIN" } });
      if (!target || target.id === actor.userId ||
          (data.operation === "RECOVER" && (!activation || target.staffRole === "OWNER" || target.staffDisabledAt))) return false;
      const removesOwner = target.staffRole === "OWNER" && !target.staffDisabledAt &&
        (data.operation === "DISABLE" || (data.operation === "ROLE" && data.role !== "OWNER"));
      if (removesOwner && await tx.user.count({ where: { role: "ADMIN", staffRole: "OWNER", staffDisabledAt: null,
        staffMustChangePassword: false } }) <= 1) return false;
      const updated = await tx.user.updateMany({ where: { id: target.id, role: "ADMIN", staffVersion: target.staffVersion },
        data: { staffVersion: { increment: 1 }, ...(data.operation === "ROLE" ? { staffRole: data.role } : {}),
          ...(data.operation === "DISABLE" ? { staffDisabledAt: new Date() } : {}),
          ...(data.operation === "ENABLE" ? { staffDisabledAt: null } : {}) } });
      if (updated.count !== 1) return false;
      targetId = target.id;
      await tx.staffSession.deleteMany({ where: { userId: targetId } });
      await tx.staffChallenge.deleteMany({ where: { userId: targetId } });
      if (data.operation === "RECOVER" && activation) {
        await tx.staffAuthenticator.deleteMany({ where: { userId: targetId } });
        await tx.staffRecoveryCode.deleteMany({ where: { userId: targetId } });
        await issueActivation(tx, { userId: targetId, version: target.staffVersion + 1 }, activation);
      }
    }
    await tx.auditLog.create({ data: { userId: actor.userId, targetId, action: `STAFF_${data.operation}`,
      details: data.operation === "CREATE" || data.operation === "ROLE" ? JSON.stringify({ role: data.role }) : null } });
    return true;
  });
}

export async function changeOwnStaffPassword(actor: { userId: string; version: number }, old: string, next: string, guard: FreshGuard) {
  if (!staffPassword.safeParse(next).success || !old || old === next || bcrypt.truncates(old)) return false;
  const where = { id: actor.userId, role: "ADMIN", staffVersion: actor.version, staffDisabledAt: null };
  const user = await prisma.user.findFirst({ where, select: { passwordHash: true } });
  if (!user || !await bcrypt.compare(old, user.passwordHash)) return false;
  const passwordHash = await bcrypt.hash(next, 12);
  return stockTransaction(async tx => {
    if (!await guard(tx)) return false;
    const changed = await tx.user.updateMany({ where, data: { passwordHash, staffMustChangePassword: false, staffVersion: { increment: 1 } } });
    if (changed.count !== 1) return false;
    await tx.staffSession.deleteMany({ where: { userId: actor.userId } });
    await tx.staffChallenge.deleteMany({ where: { userId: actor.userId } });
    await tx.auditLog.create({ data: { userId: actor.userId, targetId: actor.userId, action: "STAFF_PASSWORD_CHANGED" } });
    return true;
  });
}
