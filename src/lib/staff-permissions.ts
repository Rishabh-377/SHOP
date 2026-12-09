import type { Prisma } from "@/generated/prisma/client";

export const staffRoles = ["OWNER", "MANAGER", "CATALOG", "FULFILLMENT", "SUPPORT", "FINANCE", "ANALYST"] as const;
export type StaffRole = typeof staffRoles[number];

const permissions = [
  "overview", "products.read", "products.write", "categories.write", "inventory.read", "inventory.write",
  "orders.read", "fulfillment.write", "returns.read", "returns.write", "returns.restock",
  "refunds.read", "refunds.request", "refunds.approve", "reconciliation.read", "reconciliation.write",
  "customers.read", "finance.read", "exports.read", "staff.write", "settings.write", "audit.read", "coupons.write",
] as const;
export type Permission = typeof permissions[number];

const matrix: Record<StaffRole, readonly Permission[]> = {
  OWNER: permissions,
  MANAGER: ["overview", "products.read", "products.write", "categories.write", "inventory.read", "inventory.write",
    "orders.read", "fulfillment.write", "returns.read", "returns.write", "returns.restock", "refunds.read",
    "refunds.request", "reconciliation.read", "customers.read", "finance.read", "exports.read", "audit.read", "coupons.write"],
  CATALOG: ["overview", "products.read", "products.write", "categories.write", "inventory.read", "inventory.write",
    "returns.read", "returns.restock", "exports.read"],
  FULFILLMENT: ["overview", "orders.read", "fulfillment.write", "returns.read", "returns.write"],
  SUPPORT: ["overview", "orders.read", "returns.read", "returns.write", "customers.read", "reconciliation.read"],
  FINANCE: ["overview", "orders.read", "refunds.read", "refunds.request", "refunds.approve", "reconciliation.read",
    "reconciliation.write", "finance.read", "exports.read"],
  ANALYST: ["overview", "finance.read", "exports.read"],
};

export function staffPermissions(role: string | null | undefined): readonly Permission[] {
  const valid = staffRoles.find(candidate => candidate === role);
  return valid ? matrix[valid] : [];
}

export function hasStaffPermission(role: string | null | undefined, permission: Permission) {
  return staffPermissions(role).includes(permission);
}

export async function staffAllowed(tx: Pick<Prisma.TransactionClient, "user">, id: string, permission: Permission) {
  const user = await tx.user.findFirst({
    where: { id, role: "ADMIN", staffDisabledAt: null, staffMustChangePassword: false },
    select: { staffRole: true },
  });
  return hasStaffPermission(user?.staffRole, permission);
}
