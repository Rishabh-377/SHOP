import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { beforeAll, afterAll, expect, it, vi } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { createDatabaseAdapter } from "../../scripts/prisma-adapter.cjs";
import { defaultStorefront, publishedStorefront } from "./storefront-brand";
import { readStorefrontProfile, storefrontProfileSchema } from "./storefront-profile";
import { decodeStorefrontImage, saveStorefrontAsset, storefrontImage } from "./storefront-assets";
import { editStorefront, publishStorefront } from "./storefront-publication";
import { staffMutationGuard } from "./staff-security";
import { identityLink } from "./identity-mail";

const fixture = vi.hoisted(() => ({ db: null as unknown as PrismaClient }));
vi.mock("./prisma", () => ({ get prisma() { return fixture.db; } }));
const scratch = mkdtempSync(join(tmpdir(), "shop-brand-test-"));
let second: PrismaClient;
let owner: string;
let catalog: string;
let imageId: string;
const allowed = async () => true;
const denied = async () => false;

beforeAll(async () => {
  const pg = process.env.SHOP_PHASE5C_POSTGRES_URL;
  const file = join(scratch, "brand.db");
  const url = pg && new URL(pg);
  if (url) url.searchParams.set("schema", "brand_" + randomUUID().replaceAll("-", ""));
  else writeFileSync(file, "");
  const target = url ? url.href : "file:" + file;
  const Client = pg && process.env.SHOP_PHASE5C_POSTGRES_CLIENT ?
    createRequire(import.meta.url)(process.env.SHOP_PHASE5C_POSTGRES_CLIENT).PrismaClient as typeof PrismaClient : PrismaClient;
  execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "db", "push", "--config",
    pg ? "prisma.postgresql.config.ts" : "prisma7.config.ts"], { env: { ...process.env, DATABASE_URL: target }, stdio: ["ignore", "ignore", "inherit"] });
  fixture.db = new Client({ adapter: createDatabaseAdapter(target) });
  second = new Client({ adapter: createDatabaseAdapter(target) });
  for (const role of ["OWNER", "CATALOG"]) {
    const staff = await fixture.db.user.create({ data: { role: "ADMIN", staffRole: role, email: role + "@example.test", passwordHash: "unusable-fixture" } });
    if (role === "OWNER") owner = staff.id;
    else catalog = staff.id;
  }
}, 30_000);

afterAll(async () => {
  await fixture.db?.$disconnect();
  await second?.$disconnect();
  rmSync(scratch, { recursive: true, force: true });
});

it("validates legacy defaults and rejects inaccessible colors, unsafe links, executable profile fields and secrets", async () => {
  const original = await defaultStorefront();
  expect(storefrontProfileSchema.safeParse(original).success).toBe(true);
  const { colors } = original;
  for (const input of [
    { ...original, colors: { ...colors, accent: colors.ink } },
    { ...original, name: "Fixture\nStore" },
    { ...original, navigation: [{ label: "Danger", href: "javascript:synthetic()" }] },
    { ...original, navigation: [{ label: "External", href: "//external.example" }] },
    { ...original, social: [{ label: "Danger", href: "invalid" }] },
    { ...original, social: [{ label: "Lookalike", href: "https://instagram.com.example.test/brand" }] },
    { ...original, description: "<iframe src='/private'></iframe>" },
    { ...original, authSecret: "not a portable field" },
    { ...original, schema: 2 },
  ]) expect(storefrontProfileSchema.safeParse(input).success).toBe(false);
  expect(new URL(identityLink("/verify-email", "fixture")).pathname).toBe("/verify-email");
});

it("decodes genuine raster bytes, strips metadata and keeps the uploaded image private", async () => {
  const bytes = await sharp({ create: { width: 128, height: 124, channels: 3, background: "#847a6b" } }).png().toBuffer();
  await expect(decodeStorefrontImage(Buffer.from("<svg xmlns='fixture'>sample</svg>"))).rejects.toThrow();
  await expect(decodeStorefrontImage(Buffer.concat([bytes.subarray(0, 8), Buffer.from("invalid fake image")]))).rejects.toThrow();
  const tooBig = await sharp({ create: { width: 4097, height: 20, channels: 3, background: "#847a6b" } }).png().toBuffer();
  await expect(decodeStorefrontImage(tooBig)).rejects.toThrow();
  expect(await saveStorefrontAsset(bytes, catalog, allowed)).toBeNull();
  const saved = await saveStorefrontAsset(bytes, owner, allowed);
  imageId = saved!.id;
  expect(saved).toMatchObject({ width: 128, height: 124 });
  expect((await storefrontImage(imageId, true)).status).toBe(404);
  const privateImage = await storefrontImage(imageId, false);
  expect(privateImage.headers.get("Cache-Control")).toBe("private, no-store");
  const decoded = await sharp(Buffer.from(await privateImage.arrayBuffer())).metadata();
  expect(decoded.format).toBe("webp");
  expect(decoded.exif).toBeUndefined();
});

it("protects the draft from concurrent writes and atomically releases only the published revision's assets", async () => {
  const baseline = await defaultStorefront();
  const one = { ...baseline, name: "Fixture Studio", hero: [{ id: imageId, alt: "Fixture canvas" }] };
  const two = { ...one, name: "Alternate fixture" };
  expect(await editStorefront(owner, 0, one, denied)).toHaveProperty("error");
  const outcomes = await Promise.all([editStorefront(owner, 0, one, allowed), editStorefront(owner, 0, two, allowed)]);
  expect(outcomes.filter(item => "message" in item)).toHaveLength(1);
  const draft = await second.storefrontWorkspace.findUniqueOrThrow({ where: { id: "store" } });
  expect(draft.publishedId).toBeNull();
  expect((await publishedStorefront()).name).toBe(baseline.name);
  expect((await storefrontImage(imageId, true)).status).toBe(404);
  expect(await publishStorefront(owner, 1, "publish", null, denied)).toBe(false);
  expect(await publishStorefront(catalog, 1, "publish", null, allowed)).toBe(false);
  expect(await publishStorefront(owner, 0, "publish", null, allowed)).toBe(false);
  expect(await publishStorefront(owner, 1, "publish", null, allowed)).toBe(true);
  const live = await second.storefrontWorkspace.findUniqueOrThrow({ where: { id: "store" }, include: { published: true } });
  expect(live.published?.payload).toBe(draft.draft);
  expect((await publishedStorefront()).name).toBe(readStorefrontProfile(draft.draft)?.name);
  expect((await storefrontImage(imageId, true)).status).toBe(200);
  expect(await second.auditLog.count({ where: { action: "STOREFRONT_PUBLISH", userId: owner } })).toBe(1);
});

it("restores a versioned profile after reset and refuses a revoked staff session", async () => {
  const state = await second.storefrontWorkspace.findUniqueOrThrow({ where: { id: "store" } });
  const revision = state.publishedId!;
  const session = await fixture.db.staffSession.create({ data: { userId: owner, digest: randomUUID(), version: 0,
    seenAt: new Date(), expiresAt: new Date(Date.now() + 60_000), revokedAt: new Date() } });
  expect(await editStorefront(owner, state.version, await defaultStorefront(),
    staffMutationGuard({ userId: owner, sessionId: session.id, version: 0 }, "settings.write"))).toHaveProperty("error");
  expect(await publishStorefront(owner, state.version, "reset", null, allowed)).toBe(true);
  expect(await publishStorefront(owner, state.version + 1, "restore", revision, allowed)).toBe(true);
  const restored = await second.storefrontWorkspace.findUniqueOrThrow({ where: { id: "store" }, include: { published: true } });
  const payload = readStorefrontProfile(restored.published?.payload);
  expect(payload?.schema).toBe(1);
  expect(payload?.hero[0]?.id).toBe(imageId);
  expect(JSON.parse(restored.published!.payload)).not.toHaveProperty("authSecret");
  expect(await second.storefrontRevision.count()).toBe(3);
});
