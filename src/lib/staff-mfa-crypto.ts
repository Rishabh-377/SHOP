import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from "node:crypto";
import { Secret, TOTP } from "otpauth";

const keyIdPattern = /^[A-Za-z0-9_-]{1,32}$/;
const keyPattern = /^[A-Za-z0-9+/]{43}=$/;

export function mfaKeys() {
  const active = process.env.SHOP_MFA_ACTIVE_KEY ?? "";
  let source: unknown;
  try {
    source = JSON.parse(process.env.SHOP_MFA_KEYS ?? "{}");
  } catch {
    throw new Error("Invalid MFA key configuration");
  }
  if (!keyIdPattern.test(active) || !source || typeof source !== "object" || Array.isArray(source)) {
    throw new Error("MFA key configuration unavailable");
  }
  const keys = new Map<string, Buffer>();
  for (const [id, value] of Object.entries(source)) {
    if (!keyIdPattern.test(id) || typeof value !== "string" || !keyPattern.test(value)) throw new Error("Invalid MFA key configuration");
    const key = Buffer.from(value, "base64");
    if (key.length !== 32 || key.toString("base64") !== value) throw new Error("Invalid MFA key configuration");
    keys.set(id, key);
  }
  if (!keys.has(active)) throw new Error("Active MFA key unavailable");
  return { active, keys };
}

type Purpose = "pending" | "authenticator";
const aad = (userId: string, purpose: Purpose, id: string) => JSON.stringify(["shop-staff-mfa", 1, userId, purpose, id]);

export function sealSeed(seed: string, userId: string, purpose: Purpose) {
  const { active, keys } = mfaKeys();
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keys.get(active)!, nonce);
  cipher.setAAD(Buffer.from(aad(userId, purpose, active)));
  const encrypted = Buffer.concat([cipher.update(seed, "utf8"), cipher.final()]);
  return ["v1", active, nonce.toString("base64url"), encrypted.toString("base64url"), cipher.getAuthTag().toString("base64url")].join(".");
}

export function openSeed(record: string, userId: string, purpose: Purpose) {
  const { keys } = mfaKeys();
  const [version, id, nonce, data, tag, extra] = record.split(".");
  const key = keys.get(id);
  if (version !== "v1" || !key || !/^[\w-]{16}$/.test(nonce) || !/^[\w-]{43}$/.test(data) ||
      !/^[\w-]{22}$/.test(tag) || extra !== undefined) throw new Error("Authenticator unavailable");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(nonce, "base64url"));
  decipher.setAAD(Buffer.from(aad(userId, purpose, id)));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

export function newMfaSeed() {
  return new Secret({ buffer: Uint8Array.from(randomBytes(20)).buffer }).base32;
}

function authenticator(seed: string, label = "Staff", digits = 6) {
  return new TOTP({ issuer: "SHOP", label, algorithm: "SHA1", period: 30, digits, secret: Secret.fromBase32(seed) });
}

export function provisioningUri(seed: string, email: string) {
  return authenticator(seed, email).toString();
}

export function totpStep(seed: string, code: unknown, time = Date.now(), digits = 6) {
  if (typeof code !== "string" || code.length !== digits || !/^\d+$/.test(code)) return null;
  const step = Math.floor(time / 30_000);
  const totp = authenticator(seed, "Staff", digits);
  let match: number | null = null;
  for (const candidate of [step, step - 1]) {
    if (candidate >= 0 && timingSafeEqual(Buffer.from(code), Buffer.from(totp.generate({ timestamp: candidate * 30_000 }))) && match === null) {
      match = candidate;
    }
  }
  return match;
}
