import { createDatabaseAdapter } from "../../scripts/prisma-adapter.cjs";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrismaClient } from "@/generated/prisma/client";
import bcrypt from "bcryptjs";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { customerEmail, findCustomerByEmail, issueCustomerToken, redeemCustomerToken } from "./customer-identity";
import { takeLimit, trustedClient } from "./shared-rate-limit";
import { changeCustomerPassword, requestEmailChange, requestPasswordReset, updateCustomerProfile } from "@/app/actions/identity";
import { addCustomerAddress, registerCustomer } from "@/app/actions/customer";
import { issueGuestRecovery, redeemGuestRecovery } from "@/app/actions/guest-recovery";
import { updateAccountWishlist } from "@/app/actions/wishlist";

const fixture = vi.hoisted(() => ({
  db: null as unknown as PrismaClient, email: vi.fn(), user: null as null | { userId: string; version: number },
  hasGuest: vi.fn(), grantGuest: vi.fn(),
  deferred: [] as Array<() => Promise<void>>,
}));
vi.mock("./prisma", () => ({ get prisma() { return fixture.db; } }));
vi.mock("./storefront-brand", () => ({ publishedStorefront: async () => ({ name: "Identity Fixture Shop" }) }));
vi.mock("./identity-mail", () => ({
  identityLink: (route: string, code: string) => `http://127.0.0.1:3000${route}#${code}`,
  sendIdentityMail: fixture.email,
}));
vi.mock("./auth", () => ({ getCurrentCustomer: async () => fixture.user }));
vi.mock("./order-access", () => ({ hasGuestAccess: fixture.hasGuest, grantGuestOrderAccess: fixture.grantGuest }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/server", () => ({ after: (callback: () => Promise<void>) => fixture.deferred.push(callback) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(`redirect:${path}`); } }));
const directory = mkdtempSync(join(tmpdir(), "shop-identity-test-"));
let second: PrismaClient;
let initialHash: string;
const syntheticPassword = "synthetic-initial-password";
const replacementPassword = "synthetic-replacement-pass";
const digest = (raw: string) => createHash("sha256").update(raw).digest("hex");
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
beforeAll(async () => {
  let Client = PrismaClient;
  let target = process.env.SHOP_PHASE5C_POSTGRES_URL;
  if (target && process.env.SHOP_PHASE5C_POSTGRES_CLIENT) {
    Client = createRequire(import.meta.url)(process.env.SHOP_PHASE5C_POSTGRES_CLIENT).PrismaClient;
  } else {
    const db = join(directory, "test.db");
    target = `file:${db}`;
    writeFileSync(db, "", { flag: "wx" });
    execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "db", "push", "--config", "prisma7.config.ts"], {
      env: { ...process.env, DATABASE_URL: target }, stdio: "ignore",
    });
  }
  fixture.db = new Client({ adapter: createDatabaseAdapter(target) });
  second = new Client({ adapter: createDatabaseAdapter(target) });
  initialHash = await bcrypt.hash(syntheticPassword, 4);
});
afterAll(async () => {
  await fixture.db?.$disconnect();
  await second?.$disconnect();
  rmSync(directory, { recursive: true, force: true });
});

async function createUser(role = "CUSTOMER") {
  const email = `identity-${randomUUID()}@example.test`;
  return fixture.db.user.create({ data: { email, passwordHash: initialHash, role } });
}

async function challenge(user: { id: string; email: string }, purpose: string, expiration = new Date(Date.now() + 60_000)) {
  const raw = randomBytes(32).toString("base64url");
  await fixture.db.identityToken.create({ data: { userId: user.id, purpose, target: user.email,
    digest: digest(raw), issuedAt: new Date(), expiresAt: expiration } });
  return raw;
}

it("normalizes email and keeps admin identities outside customer recovery", async () => {
  fixture.email.mockClear();
  const admin = await createUser("ADMIN");
  expect(customerEmail.parse(`  ${admin.email.toUpperCase()}  `)).toBe(admin.email);
  expect(await findCustomerByEmail(admin.email)).toBeNull();
  const publicAdmin = await requestPasswordReset(null, form({ email: admin.email }));
  const nonexistent = await requestPasswordReset(null, form({ email: "missing-identity@example.test" }));
  expect(publicAdmin).toEqual(nonexistent);
  await Promise.all(fixture.deferred.splice(0).map(callback => callback()));
  expect(fixture.email).not.toHaveBeenCalled();
});

it("hashes verification codes and throttles resend without marking the mailbox verified", async () => {
  fixture.email.mockClear();
  const user = await createUser();
  await issueCustomerToken(user.id, "VERIFY");
  await issueCustomerToken(user.id, "VERIFY");
  expect(fixture.email).toHaveBeenCalledTimes(1);
  const token = String(fixture.email.mock.calls[0][2]).match(/#([A-Za-z0-9_-]{43})/)?.[1] ?? "";
  const record = await fixture.db.identityToken.findUnique({ where: { digest: digest(token) } });
  expect(record).toMatchObject({ target: user.email, purpose: "VERIFY" });
  expect(record?.digest).not.toBe(token);
  expect(await fixture.db.user.findUnique({ where: { id: user.id } })).toMatchObject({ emailVerifiedAt: null });
  expect(await redeemCustomerToken(token, "reset", replacementPassword)).toBe(false);
  const verification = await Promise.allSettled([
    redeemCustomerToken(token, "verification"), redeemCustomerToken(token, "verification"),
  ]);
  expect(verification.filter(result => result.status === "fulfilled" && result.value)).toHaveLength(1);
  expect(await redeemCustomerToken(token, "verification")).toBe(false);
});

it("rejects expired verification and reset challenges", async () => {
  const user = await createUser();
  expect(await redeemCustomerToken(await challenge(user, "VERIFY", new Date(0)), "verification")).toBe(false);
  expect(await redeemCustomerToken(await challenge(user, "RESET", new Date(0)), "reset", replacementPassword)).toBe(false);
});

it("registers a normalized email once and keeps the duplicate response neutral", async () => {
  const email = `register-${randomUUID()}@example.test`;
  const params = { name: "Fixture Customer", email, password: syntheticPassword };
  const results = await Promise.all([
    registerCustomer(null, form(params)),
    registerCustomer(null, form({ ...params, email: email.toUpperCase() })),
  ]);
  expect(results[0]).toEqual(results[1]);
  expect(fixture.deferred).toHaveLength(1);
  await Promise.all(fixture.deferred.splice(0).map(callback => callback()));
  expect(await fixture.db.user.count({ where: { email } })).toBe(1);
  expect(await fixture.db.user.findUnique({ where: { email } })).toMatchObject({ emailVerifiedAt: null });
});

it("verifies a new email, keeps the customer ID and notifies the old mailbox", async () => {
  const created = await createUser();
  const user = await fixture.db.user.update({ where: { id: created.id }, data: { emailVerifiedAt: new Date() } });
  const email = `changed-${randomUUID()}@example.test`;
  fixture.email.mockClear();
  fixture.user = { userId: user.id, version: user.updatedAt.getTime() };
  try {
    await requestEmailChange(null, form({ email, currentPassword: syntheticPassword }));
    expect(await fixture.db.user.findUnique({ where: { id: user.id } })).toMatchObject({ email: user.email });
    const token = String(fixture.email.mock.calls[0][2]).match(/#([A-Za-z0-9_-]{43})/)?.[1] ?? "";
    expect(await redeemCustomerToken(token, "verification")).toBe(true);
    expect(await redeemCustomerToken(token, "verification")).toBe(false);
    const current = await fixture.db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(current.email).toBe(email);
    expect(current.updatedAt.getTime()).toBeGreaterThan(fixture.user.version);
    expect(fixture.email.mock.calls[0].slice(0, 2)).toEqual([email, "Confirm your new Identity Fixture Shop email"]);
    expect(fixture.email.mock.calls[1].slice(0, 2)).toEqual([user.email, "Your Identity Fixture Shop email changed"]);
  } finally { fixture.user = null; }
});

it("requires the current password and clears outstanding challenges after a password change", async () => {
  const user = await createUser();
  const token = await challenge(user, "RESET");
  fixture.user = { userId: user.id, version: user.updatedAt.getTime() };
  try {
    expect(await changeCustomerPassword(null, form({ currentPassword: "invalid", password: replacementPassword })))
      .toHaveProperty("error");
    expect(await changeCustomerPassword(null, form({ currentPassword: syntheticPassword, password: replacementPassword })))
      .toHaveProperty("message");
    expect(await redeemCustomerToken(token, "reset", syntheticPassword)).toBe(false);
    const current = await fixture.db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(current.updatedAt.getTime()).toBeGreaterThan(fixture.user.version);
    expect(await bcrypt.compare(replacementPassword, current.passwordHash)).toBe(true);
  } finally { fixture.user = null; }
});

it("consumes a reset once and advances the session version without changing ownership", async () => {
  const user = await createUser();
  const token = await challenge(user, "RESET");
  const changes = await Promise.allSettled([
    redeemCustomerToken(token, "reset", replacementPassword), redeemCustomerToken(token, "reset", replacementPassword),
  ]);
  if (changes.some((change) => change.status === "rejected")) {
    expect(await redeemCustomerToken(token, "reset", replacementPassword)).toBe(false);
  }
  expect(changes.filter((entry) => entry.status === "fulfilled" && entry.value)).toHaveLength(1);
  const after = await fixture.db.user.findUniqueOrThrow({ where: { id: user.id } });
  expect(after.updatedAt.getTime()).toBeGreaterThan(user.updatedAt.getTime());
  expect(after.email).toBe(user.email);
  expect(await bcrypt.compare(replacementPassword, after.passwordHash)).toBe(true);
});

it("accepts exactly the configured rate across independent clients and reclaims expired records", async () => {
  const id = randomUUID();
  const limits = await Promise.all(Array.from({ length: 12 }, (_, i) =>
    takeLimit("fixture-concurrent", id, 5, 60, i % 2 ? fixture.db : second, 1000)));
  expect(limits.filter(Boolean)).toHaveLength(5);
  expect(await second.requestLimit.findFirst({ where: { expiresAt: 1060 } })).toMatchObject({ count: 5 });
  expect(await takeLimit("fixture-concurrent", id, 5, 60, second, 1061)).toBe(true);
  expect(await fixture.db.requestLimit.findFirst({ where: { expiresAt: 1060 } })).toBeNull();
});

it("ignores forwarding headers and fails closed on limiter failure", async () => {
  expect(trustedClient(new Headers({ "x-forwarded-for": "198.51.100.1" }))).toBe("shared");
  vi.stubEnv("SHOP_TRUSTED_CLIENT_HEADER", "x-shop-client");
  try {
    expect(trustedClient(new Headers({ "x-shop-client": "198.51.100.1, 198.51.100.2" }))).toBe("shared");
    expect(trustedClient(new Headers({ "x-shop-client": "198.51.100.1" }))).toBe("198.51.100.1");
  } finally { vi.unstubAllEnvs(); }
  const failure = { $executeRaw: vi.fn().mockRejectedValue(new Error("fixture")), $queryRaw: vi.fn() };
  expect(await takeLimit("backend-test", "fixture", 1, 60, failure)).toBe(false);
});

it("rejects anonymous profile updates and cross-customer address edits", async () => {
  const owner = await createUser();
  const outsider = await createUser();
  const address = await fixture.db.address.create({ data: { userId: owner.id, name: "Fixture Owner",
    street: "123 Fixture Street", city: "Fixture City", state: "CA", postalCode: "90210" } });
  fixture.user = null;
  expect(await updateCustomerProfile(null, form({ name: "Changed", phone: "" }))).toHaveProperty("error");
  fixture.user = { userId: outsider.id, version: outsider.updatedAt.getTime() };
  try {
    expect(await addCustomerAddress(null, form({ addressId: address.id, name: "Wrong Owner", street: address.street,
      city: address.city, state: address.state, postalCode: address.postalCode, isDefault: "true" }))).toHaveProperty("error");
    expect(await fixture.db.address.findUnique({ where: { id: address.id } })).toMatchObject({ name: "Fixture Owner" });
  } finally { fixture.user = null; }
});

it("keeps a single default shipping address under overlapping updates", async () => {
  const user = await createUser();
  const shipping = { name: "Fixture Customer", street: "123 Fixture Street", city: "Fixture City", state: "CA", postalCode: "90210" };
  const first = await fixture.db.address.create({ data: { ...shipping, userId: user.id } });
  const secondAddress = await fixture.db.address.create({ data: { ...shipping, userId: user.id } });
  const order = await fixture.db.order.create({ data: { userId: user.id, customerEmail: user.email, totalAmount: 900,
    shippingAddress: shipping.street, shippingCity: shipping.city, shippingState: shipping.state, shippingPostal: shipping.postalCode } });
  fixture.user = { userId: user.id, version: user.updatedAt.getTime() };
  try {
    const changes = await Promise.all([first, secondAddress].map(({ id }) =>
      addCustomerAddress(null, form({ ...shipping, street: "456 Fixture Street", addressId: id, isDefault: "true" }))));
    expect(changes.some(result => result.success)).toBe(true);
    expect(await second.address.count({ where: { userId: user.id, isDefault: true } })).toBe(1);
    expect(await second.order.findUnique({ where: { id: order.id } })).toMatchObject({ shippingAddress: shipping.street });
  } finally { fixture.user = null; }
});

it("keeps wishlist merging duplicate-free and scoped to the current account", async () => {
  const user = await createUser();
  const other = await createUser();
  const slug = `identity-${randomUUID()}`;
  const product = await fixture.db.product.create({ data: { slug, title: "Fixture", description: "Fixture product",
    imageUrl: "/demo/image-unavailable.webp", priceInCents: 1200 } });
  fixture.user = { userId: user.id, version: user.updatedAt.getTime() };
  try {
    expect(await updateAccountWishlist(other.id, { kind: "sync", ids: [product.id] })).toBeNull();
    expect(await updateAccountWishlist(user.id, { kind: "sync", ids: [product.id, product.id] })).toHaveLength(1);
    expect(await updateAccountWishlist(user.id, { kind: "add", id: product.id })).toHaveLength(1);
    expect(await second.wishlistItem.count({ where: { userId: other.id } })).toBe(0);
    expect(await updateAccountWishlist(user.id, { kind: "remove", id: product.id })).toEqual([]);
    await Promise.all([
      updateAccountWishlist(user.id, { kind: "add", id: product.id }),
      updateAccountWishlist(user.id, { kind: "add", id: product.id }),
    ]);
    expect(await second.wishlistItem.count({ where: { userId: user.id, productId: product.id } })).toBe(1);
    await Promise.all([
      updateAccountWishlist(user.id, { kind: "remove", id: product.id }),
      updateAccountWishlist(user.id, { kind: "remove", id: product.id }),
    ]);
    expect(await second.wishlistItem.count({ where: { userId: user.id, productId: product.id } })).toBe(0);
  } finally { fixture.user = null; }
});

it("allows guest transfer only from the original scoped credential and consumes the same-order code once", async () => {
  const reference = `pi_${randomUUID().replaceAll("-", "")}`;
  const another = `pi_${randomUUID().replaceAll("-", "")}`;
  for (const paymentIntentId of [reference, another]) await fixture.db.order.create({ data: {
    customerEmail: "guest@example.test", totalAmount: 900, paymentIntentId,
  } });
  fixture.hasGuest.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  expect(await issueGuestRecovery(null, form({ reference }))).not.toHaveProperty("code");
  const issued = await issueGuestRecovery(null, form({ reference }));
  const code = issued?.code ?? "";
  expect(code).toMatch(/^[\w-]{43}$/);
  expect(await redeemGuestRecovery(null, form({ reference: another, code }))).toHaveProperty("message");
  await expect(redeemGuestRecovery(null, form({ reference, code }))).rejects.toThrow(`redirect:/orders/${reference}`);
  expect(await redeemGuestRecovery(null, form({ reference, code }))).toHaveProperty("message");
  expect(await fixture.db.order.findUnique({ where: { paymentIntentId: reference } })).toMatchObject({ userId: null });
});
