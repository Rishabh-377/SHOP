import type { Prisma } from "@/generated/prisma/client";
import type { FreshGuard, StaffGuard } from "./staff-security";
import { prisma } from "./prisma";
import { staffAllowed } from "./staff-permissions";
import { stockTransaction } from "./stock-transaction";
import { readStorefrontProfile, storefrontAssetIds, storefrontProfileSchema } from "./storefront-profile";

export async function editStorefront(actor: string, version: number, input: unknown, guard: StaffGuard) {
  const profile = storefrontProfileSchema.safeParse(input);
  if (!profile.success) return { error: profile.error.issues[0]?.message ?? "Review the profile fields." };
  return stockTransaction(async tx => {
    if (!await guard(tx) || !await staffAllowed(tx, actor, "settings.write")) return { error: "A current settings session is required." };
    if (!await claimWorkspace(tx, version)) return { error: "The draft changed. Reload before saving your edits." };
    const ids = storefrontAssetIds(profile.data);
    if (await tx.storefrontAsset.count({ where: { id: { in: ids } } }) !== ids.length) throw new Error("Upload the profile images first.");
    await tx.storefrontWorkspace.update({ where: { id: "store" }, data: { draft: JSON.stringify(profile.data) } });
    await tx.auditLog.create({ data: { userId: actor, action: "STOREFRONT_DRAFT_SAVED", targetId: "store" } });
    return { message: "Draft saved. The public storefront still shows its published profile.", version: version + 1 };
  }, true);
}

async function claimWorkspace(tx: Prisma.TransactionClient, version: number) {
  if (!Number.isSafeInteger(version) || version < 0 || version >= 2147483647) return false;
  await tx.storefrontWorkspace.upsert({ where: { id: "store" }, update: {}, create: { id: "store" } });
  return (await tx.storefrontWorkspace.updateMany({
    where: { id: "store", version }, data: { version: { increment: 1 } },
  })).count === 1;
}

export async function publishStorefront(actor: string, version: number, operation: "publish" | "restore" | "reset",
  revisionId: string | null, guard: FreshGuard) {
  return stockTransaction(async tx => {
    if (!await guard(tx) || !await staffAllowed(tx, actor, "settings.write")) return false;
    if (!await claimWorkspace(tx, version)) return false;
    const state = await tx.storefrontWorkspace.findUniqueOrThrow({ where: { id: "store" } });
    const payload = operation === "restore" ? (await tx.storefrontRevision.findUnique({
      where: { id: revisionId ?? "" }, select: { payload: true },
    }))?.payload : state.draft;
    const profile = readStorefrontProfile(payload);
    const fallback = operation === "reset" || (operation === "restore" && payload === "null");
    if (!fallback && !profile) throw new Error("A valid saved draft or revision is required.");
    const released = profile && !fallback ? storefrontAssetIds(profile) : [];
    if (await tx.storefrontAsset.count({ where: { id: { in: released } } }) !== released.length) throw new Error("An image is missing.");
    await tx.storefrontAsset.updateMany({ where: { id: { in: released }, publishedAt: null }, data: { publishedAt: new Date() } });
    const revision = await tx.storefrontRevision.create({ data: { payload: fallback ? "null" : JSON.stringify(profile), actor } });
    await tx.storefrontWorkspace.update({ where: { id: "store" }, data: {
      publishedId: revision.id, draft: fallback ? null : revision.payload,
    } });
    await tx.auditLog.create({ data: { userId: actor, action: "STOREFRONT_" + operation.toUpperCase(), targetId: revision.id,
      details: revisionId ? JSON.stringify({ sourceRevision: revisionId }) : undefined } });
    return true;
  }, true);
}

export async function getStorefrontWorkspace() {
  return prisma.storefrontWorkspace.findUnique({ where: { id: "store" }, include: {
    published: { select: { id: true, payload: true, createdAt: true } },
  } });
}
