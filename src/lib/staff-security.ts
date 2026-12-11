import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "./prisma";
import { staffPermissions, type Permission } from "./staff-permissions";
import { takeLimit } from "./shared-rate-limit";
import { stockTransaction } from "./stock-transaction";
import { mfaKeys, newMfaSeed, openSeed, sealSeed, totpStep } from "./staff-mfa-crypto";

export const STAFF_COOKIE = "shop_staff_session";
export const CHALLENGE_COOKIE = "shop_staff_challenge";
export const SESSION_SECONDS = 8 * 60 * 60;
export const CHALLENGE_SECONDS = 5 * 60;
const idle = 30 * 60_000;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

type Tx = Prisma.TransactionClient;
type Account = { userId: string; version: number };
export type StaffActor = Account & { sessionId: string };
type Stage = "TEMP" | "ACTIVATION" | "LOGIN" | "ENROLL";
type Challenge = Account & { digest: string; returnTo: string };

export const opaqueToken = () => randomBytes(32).toString("base64url");
export const verifier = (purpose: string, token: string) =>
  createHash("sha256").update(JSON.stringify(["shop", purpose, token])).digest("hex");

function accountFilter(actor: Account) {
  return { id: actor.userId, role: "ADMIN", staffVersion: actor.version, staffDisabledAt: null };
}

async function lockAccount(tx: Tx, actor: Account, mustChange = false) {
  return (await tx.user.updateMany({
    where: { ...accountFilter(actor), staffMustChangePassword: mustChange },
    data: { staffVersion: { increment: 0 } },
  })).count === 1;
}

async function event(tx: Tx, action: string, userId: string, targetId = userId, details?: object) {
  await tx.auditLog.create({ data: { action, userId, targetId, details: details ? JSON.stringify(details) : null } });
}

function challengeFilter(token: string) {
  return { digest: verifier("challenge", token), expiresAt: { gt: new Date() } };
}

export async function getStaffChallenge(token: string | undefined) {
  if (!token || !tokenPattern.test(token)) return null;
  mfaKeys();
  const record = await prisma.staffChallenge.findFirst({ where: challengeFilter(token),
    include: { user: { select: { id: true, email: true, staffVersion: true, role: true, staffRole: true, staffDisabledAt: true } } } });
  if (!record || record.user.staffVersion !== record.version || record.user.role !== "ADMIN" ||
      record.user.staffDisabledAt || !staffPermissions(record.user.staffRole).length) return null;
  return record;
}

async function createChallenge(tx: Tx, actor: Account, stage: Stage, returnTo: string) {
  const token = opaqueToken();
  await tx.staffChallenge.create({ data: {
    digest: verifier("challenge", token), ...actor, purpose: stage, returnTo,
    expiresAt: new Date(Date.now() + CHALLENGE_SECONDS * 1000),
    ...(stage === "ENROLL" ? { pending: sealSeed(newMfaSeed(), actor.userId, "pending") } : {}),
  } });
  return token;
}

export async function startStaffChallenge(actor: Account, mustChange: boolean, returnTo: string) {
  mfaKeys();
  return stockTransaction(async tx => {
    if (!await lockAccount(tx, actor, mustChange)) return null;
    await tx.staffChallenge.deleteMany({ where: { userId: actor.userId, expiresAt: { lte: new Date() } } });
    const factor = await tx.staffAuthenticator.findUnique({ where: { userId: actor.userId }, select: { userId: true } });
    return createChallenge(tx, actor, mustChange ? "TEMP" : factor ? "LOGIN" : "ACTIVATION", returnTo);
  });
}

async function consumeChallenge(tx: Tx, input: Challenge, purpose: Stage) {
  return (await tx.staffChallenge.deleteMany({ where: {
    digest: input.digest, userId: input.userId, version: input.version, purpose, expiresAt: { gt: new Date() },
  } })).count === 1;
}

export async function replaceTemporaryPassword(challenge: Challenge, password: string, proof: unknown) {
  if (typeof proof !== "string" || !tokenPattern.test(proof)) return null;
  return stockTransaction(async tx => {
    if (!await lockAccount(tx, challenge, true)) return null;
    const activation = await tx.staffChallenge.findFirst({ where: { digest: verifier("activation", proof),
      userId: challenge.userId, version: challenge.version, purpose: "ISSUED", expiresAt: { gt: new Date() },
    }, select: { digest: true } });
    if (!activation) return null;
    const current = await tx.user.findUniqueOrThrow({ where: { id: challenge.userId }, select: { passwordHash: true } });
    if (await bcrypt.compare(password, current.passwordHash) || !await consumeChallenge(tx, challenge, "TEMP")) return null;
    const passwordHash = await bcrypt.hash(password, 12);
    await tx.staffChallenge.deleteMany({ where: { userId: challenge.userId } });
    const user = await tx.user.update({ where: { id: challenge.userId }, data: {
      passwordHash, staffMustChangePassword: false, staffVersion: { increment: 1 },
    }, select: { staffVersion: true } });
    await tx.staffSession.deleteMany({ where: { userId: challenge.userId } });
    await event(tx, "STAFF_PASSWORD_CHANGED", challenge.userId);
    await event(tx, "STAFF_ENROLLMENT_STARTED", challenge.userId);
    return createChallenge(tx, { userId: challenge.userId, version: user.staffVersion }, "ENROLL", challenge.returnTo);
  });
}

export async function beginEnrollment(challenge: Challenge, proof: string, recovery: boolean) {
  const purpose = recovery ? "LOGIN" : "ACTIVATION";
  const normalized = recovery ? proof.replaceAll("-", "").toLowerCase() : proof.trim();
  if (recovery ? !/^[a-f0-9]{32}$/.test(normalized) : !tokenPattern.test(normalized)) return null;
  return stockTransaction(async tx => {
    if (!await lockAccount(tx, challenge) || !await tx.staffChallenge.findFirst({ where: {
      digest: challenge.digest, userId: challenge.userId, version: challenge.version, purpose, expiresAt: { gt: new Date() },
    }, select: { digest: true } })) return null;
    const consumed = recovery ? await tx.staffRecoveryCode.deleteMany({ where: {
      digest: verifier("recovery", normalized), userId: challenge.userId, expiresAt: { gt: new Date() },
    } }) : await tx.staffChallenge.deleteMany({ where: {
      digest: verifier("activation", normalized), userId: challenge.userId, version: challenge.version,
      purpose: "ISSUED", expiresAt: { gt: new Date() },
    } });
    if (consumed.count !== 1) return null;
    await tx.staffChallenge.deleteMany({ where: { userId: challenge.userId, purpose: { in: ["ACTIVATION", "LOGIN", "ENROLL", "ISSUED"] } } });
    let version = challenge.version;
    if (recovery) {
      await tx.staffSession.deleteMany({ where: { userId: challenge.userId } });
      await tx.staffAuthenticator.deleteMany({ where: { userId: challenge.userId } });
      await tx.staffRecoveryCode.deleteMany({ where: { userId: challenge.userId } });
      version = (await tx.user.update({ where: { id: challenge.userId }, data: { staffVersion: { increment: 1 } } })).staffVersion;
      await event(tx, "STAFF_RECOVERY_CODE_CONSUMED", challenge.userId);
    }
    const token = await createChallenge(tx, { userId: challenge.userId, version }, "ENROLL", challenge.returnTo);
    await event(tx, "STAFF_ENROLLMENT_STARTED", challenge.userId);
    return token;
  });
}

async function createSession(tx: Tx, actor: Account) {
  const token = opaqueToken();
  const now = new Date();
  await tx.staffSession.deleteMany({ where: { userId: actor.userId, expiresAt: { lte: now } } });
  await tx.staffSession.create({ data: { digest: verifier("session", token), ...actor,
    seenAt: now, expiresAt: new Date(now.getTime() + SESSION_SECONDS * 1000) } });
  return token;
}

async function generateRecoveryCodes(tx: Tx, userId: string) {
  const codes = Array.from({ length: 10 }, () => randomBytes(16).toString("hex"));
  await tx.staffRecoveryCode.deleteMany({ where: { userId } });
  const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60_000);
  await tx.staffRecoveryCode.createMany({ data: codes.map(code => ({ userId, digest: verifier("recovery", code), expiresAt })) });
  return codes.map(code => code.match(/.{4}/g)!.join("-"));
}

export async function confirmEnrollment(challenge: Challenge, code: unknown) {
  return stockTransaction(async tx => {
    if (!await lockAccount(tx, challenge)) return null;
    const current = await tx.staffChallenge.findUnique({ where: { digest: challenge.digest } });
    if (!current?.pending || current.userId !== challenge.userId || current.version !== challenge.version ||
        current.purpose !== "ENROLL" || current.expiresAt <= new Date()) return null;
    const seed = openSeed(current.pending, challenge.userId, "pending");
    const step = totpStep(seed, code);
    if (step === null || !await consumeChallenge(tx, challenge, "ENROLL")) return null;
    const factor = { secret: sealSeed(seed, challenge.userId, "authenticator"), lastStep: step };
    await tx.staffAuthenticator.upsert({ where: { userId: challenge.userId }, update: factor,
      create: { userId: challenge.userId, ...factor } });
    const user = await tx.user.update({ where: { id: challenge.userId }, data: { staffVersion: { increment: 1 } } });
    await tx.staffSession.deleteMany({ where: { userId: challenge.userId } });
    await tx.staffChallenge.deleteMany({ where: { userId: challenge.userId } });
    const codes = await generateRecoveryCodes(tx, challenge.userId);
    await event(tx, "STAFF_ENROLLMENT_COMPLETED", challenge.userId);
    return { codes, token: await createSession(tx, { userId: challenge.userId, version: user.staffVersion }) };
  });
}

async function acceptCode(tx: Tx, userId: string, code: unknown) {
  const factor = await tx.staffAuthenticator.findUnique({ where: { userId } });
  if (!factor) return false;
  const seed = openSeed(factor.secret, userId, "authenticator");
  const step = totpStep(seed, code);
  if (step === null || step <= factor.lastStep) return false;
  const { active } = mfaKeys();
  return (await tx.staffAuthenticator.updateMany({ where: { userId, lastStep: { lt: step }, secret: factor.secret },
    data: { lastStep: step, ...(factor.secret.split(".")[1] === active ? {} : { secret: sealSeed(seed, userId, "authenticator") }) } })).count === 1;
}

export async function finishStaffLogin(challenge: Challenge, code: unknown) {
  return stockTransaction(async tx => {
    const current = await tx.staffChallenge.findUnique({ where: { digest: challenge.digest } });
    if (!current || current.purpose !== "LOGIN" || current.userId !== challenge.userId ||
        current.version !== challenge.version || current.expiresAt <= new Date() ||
        !await lockAccount(tx, challenge)) return null;
    if (!await acceptCode(tx, challenge.userId, code)) {
      await event(tx, "STAFF_MFA_DENIED", challenge.userId);
      return null;
    }
    if (!await consumeChallenge(tx, challenge, "LOGIN")) throw new Error("Challenge unavailable");
    await event(tx, "STAFF_MFA_VERIFIED", challenge.userId);
    return createSession(tx, { userId: challenge.userId, version: challenge.version });
  });
}

function liveSession(now: Date) {
  return { method: "PASSWORD_TOTP", expiresAt: { gt: now }, revokedAt: null, seenAt: { gt: new Date(now.getTime() - idle) } };
}

export async function readStaffSession(token: string | undefined, permission?: Permission) {
  if (!token || !tokenPattern.test(token)) return null;
  const now = new Date();
  const session = await prisma.staffSession.findFirst({ where: { digest: verifier("session", token), ...liveSession(now) },
    include: { user: { select: { id: true, email: true, name: true, role: true, staffVersion: true, staffRole: true,
      staffDisabledAt: true, staffMustChangePassword: true, staffAuthenticator: { select: { secret: true } } } } } });
  if (!session) return null;
  const user = session.user;
  const permissions = staffPermissions(user.staffRole);
  if (user.role !== "ADMIN" || user.staffVersion !== session.version || user.staffDisabledAt ||
      user.staffMustChangePassword || !user.staffAuthenticator || !permissions.length ||
      (permission && !permissions.includes(permission))) return null;
  try {
    openSeed(user.staffAuthenticator.secret, user.id, "authenticator");
  } catch {
    return null;
  }
  if (session.seenAt.getTime() <= now.getTime() - 60_000) {
    await prisma.staffSession.updateMany({ where: { id: session.id, ...liveSession(now),
      seenAt: { gt: new Date(now.getTime() - idle), lte: new Date(now.getTime() - 60_000) } }, data: { seenAt: now } });
  }
  return { sessionId: session.id, userId: user.id, version: session.version, email: user.email, name: user.name,
    role: user.role, staffRole: user.staffRole, permissions };
}

export type FreshGuard = (tx: Tx) => Promise<boolean>;

export async function prepareFreshGuard(actor: StaffActor, permission: Permission | null, purpose: string,
  target: string, form: FormData): Promise<FreshGuard> {
  if (!await takeLimit("staff-fresh-account", actor.userId, 10, 300) ||
      !await takeLimit("staff-fresh-session", actor.sessionId, 8, 300)) return async () => false;
  return freshStaffGuard(actor, permission, purpose, target, form.get("currentPassword"), form.get("otp"));
}

export async function issueActivation(tx: Tx, actor: Account, raw: string) {
  await tx.staffChallenge.deleteMany({ where: { userId: actor.userId } });
  await tx.staffChallenge.create({ data: { digest: verifier("activation", raw), ...actor, purpose: "ISSUED", returnTo: "/admin",
    expiresAt: new Date(Date.now() + 15 * 60_000) } });
}

export function freshStaffGuard(actor: StaffActor, permission: Permission | null, purpose: string, target: string,
  password: unknown, code: unknown): FreshGuard {
  // Credentials authorize only this server-selected operation and target. No elevated token is issued.
  return async tx => {
    if (typeof password !== "string" || !password || bcrypt.truncates(password) || !await lockAccount(tx, actor)) return false;
    const now = new Date();
    const session = await tx.staffSession.updateMany({ where: { id: actor.sessionId, userId: actor.userId, version: actor.version,
      ...liveSession(now) }, data: { seenAt: now } });
    if (session.count !== 1) return false;
    const user = await tx.user.findUniqueOrThrow({ where: { id: actor.userId }, select: { passwordHash: true, staffRole: true } });
    if ((permission && !staffPermissions(user.staffRole).includes(permission)) ||
        !await bcrypt.compare(password, user.passwordHash) || !await acceptCode(tx, actor.userId, code)) {
      await event(tx, "STAFF_FRESH_AUTH_DENIED", actor.userId, target, { purpose });
      return false;
    }
    await event(tx, "STAFF_FRESH_AUTH_CONSUMED", actor.userId, target, { purpose });
    return true;
  };
}

export async function revokeStaffSessions(actor: StaffActor, id?: string) {
  return stockTransaction(async tx => {
    if (!await lockAccount(tx, actor) || !await tx.staffSession.findFirst({ where: { id: actor.sessionId, userId: actor.userId,
      version: actor.version, ...liveSession(new Date()) }, select: { id: true } })) return;
    if (!id) {
      await tx.user.update({ where: { id: actor.userId }, data: { staffVersion: { increment: 1 } } });
      await tx.staffChallenge.deleteMany({ where: { userId: actor.userId } });
    }
    await tx.staffSession.updateMany({ where: { userId: actor.userId, version: actor.version, revokedAt: null,
      ...(id ? { id } : {}) }, data: { revokedAt: new Date() } });
    await event(tx, id ? "STAFF_SESSION_REVOKED" : "STAFF_SESSIONS_REVOKED", actor.userId);
  });
}

export async function renewStaffFactor(actor: StaffActor, guard: FreshGuard, replace: boolean) {
  return stockTransaction(async tx => {
    if (!await guard(tx)) return null;
    if (!replace) {
      const codes = await generateRecoveryCodes(tx, actor.userId);
      await event(tx, "STAFF_RECOVERY_CODES_REGENERATED", actor.userId);
      return { codes };
    }
    await tx.staffChallenge.deleteMany({ where: { userId: actor.userId } });
    const token = await createChallenge(tx, { userId: actor.userId, version: actor.version }, "ENROLL", "/admin/staff/security");
    await event(tx, "STAFF_FACTOR_REPLACEMENT_STARTED", actor.userId);
    return { token };
  });
}
