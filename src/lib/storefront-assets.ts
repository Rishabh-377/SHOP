import { createHash } from "node:crypto";
import sharp from "sharp";
import { prisma } from "./prisma";
import { stockTransaction } from "./stock-transaction";
import { staffAllowed } from "./staff-permissions";
import type { Prisma } from "@/generated/prisma/client";
import { storefrontAssetId } from "./storefront-profile";
import type { FreshGuard, StaffGuard } from "./staff-security";

export const storefrontUploadMax = 768 * 1024;
const maxOutput = 512 * 1024;
const maxPixels = 4_194_304;

export async function decodeStorefrontImage(data: Uint8Array) {
  if (data.byteLength > storefrontUploadMax || data.byteLength < 12) throw new Error("Images must be under 768 KiB.");
  const bytes = Buffer.from(data);
  const signature = bytes.subarray(0, 8).toString("hex");
  if (!signature.startsWith("ffd8ff") && signature !== "89504e470d0a1a0a" &&
      !(bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP")) {
    throw new Error("Choose a JPEG, PNG or WebP image.");
  }
  const engine = sharp(bytes, { limitInputPixels: maxPixels, failOn: "warning", sequentialRead: true });
  const info = await engine.metadata();
  if (!info.width || !info.height || info.width > 4096 || info.height > 4096 ||
      (info.pages ?? 1) !== 1 || !["jpeg", "png", "webp"].includes(info.format ?? "")) throw new Error("Invalid image dimensions or unsupported animation.");
  const converted = await engine.rotate().resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 77 }).toBuffer({ resolveWithObject: true });
  if (converted.data.byteLength > maxOutput) throw new Error("The optimized image exceeds 512 KiB.");
  return { id: createHash("sha256").update(converted.data).digest("hex"), bytes: new Uint8Array(converted.data),
    width: converted.info.width, height: converted.info.height };
}

export async function saveStorefrontAsset(data: Uint8Array, actor: string, guard: StaffGuard) {
  const image = await decodeStorefrontImage(data);
  return stockTransaction(async tx => {
    if (!await guard(tx) || !await staffAllowed(tx, actor, "settings.write")) return null;
    await lockStorefrontAssets(tx);
    const existing = await tx.storefrontAsset.findUnique({ where: { id: image.id }, select: { id: true, width: true, height: true } });
    if (existing) return existing;
    if (await tx.storefrontAsset.count() >= 48) throw new Error("The image library has reached its limit.");
    return tx.storefrontAsset.create({ data: image, select: { id: true, width: true, height: true } });
  }, true);
}

async function lockStorefrontAssets(tx: Prisma.TransactionClient) {
  await tx.storefrontWorkspace.upsert({ where: { id: "store" }, update: {}, create: { id: "store" } });
  await tx.$executeRaw`UPDATE storefront_workspace SET version = version WHERE id = 'store'`;
}

export async function reclaimStorefrontAsset(id: string, actor: string, guard: FreshGuard) {
  if (!storefrontAssetId.safeParse(id).success) return false;
  return stockTransaction(async tx => {
    if (!await guard(tx) || !await staffAllowed(tx, actor, "settings.write")) return false;
    // Saving and publication claim the same workspace row before reading asset references.
    await lockStorefrontAssets(tx);
    const [draft, revision] = await Promise.all([
      tx.storefrontWorkspace.findFirst({ where: { id: "store", draft: { contains: id } }, select: { id: true } }),
      tx.storefrontRevision.findFirst({ where: { payload: { contains: id } }, select: { id: true } }),
    ]);
    // IDs are stored as verbatim lowercase hex in JSON. Conservative matches also protect unknown revision fields.
    if (draft || revision) return false;
    const deleted = await tx.storefrontAsset.deleteMany({ where: { id, publishedAt: null } });
    if (deleted.count !== 1) return false;
    await tx.auditLog.create({ data: { userId: actor, action: "STOREFRONT_ASSET_RECLAIMED", targetId: id } });
    return true;
  }, true);
}

export async function storefrontImage(id: string, publishedOnly: boolean) {
  if (!/^[a-f0-9]{64}$/.test(id)) return new Response(null, { status: 404 });
  const row = await prisma.storefrontAsset.findFirst({ where: { id, ...(publishedOnly ? { publishedAt: { not: null } } : {}) },
    select: { bytes: true } });
  if (!row) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(new Uint8Array(row.bytes), { headers: {
    "Content-Type": "image/webp", "X-Content-Type-Options": "nosniff",
    "Cache-Control": publishedOnly ? "public, max-age=31536000, immutable" : "private, no-store",
  } });
}
