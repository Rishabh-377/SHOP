import { SignJWT } from "jose/jwt/sign";
import { jwtVerify } from "jose/jwt/verify";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { prisma } from "./prisma";
import { STAFF_COOKIE, CHALLENGE_COOKIE, SESSION_SECONDS, CHALLENGE_SECONDS, readStaffSession } from "./staff-security";
import { ADMIN_COOKIE_NAME, LEGACY_ADMIN_COOKIE_NAME } from "./admin-session";
import { type Permission } from "./staff-permissions";
import { sessionSecret } from "./session-secret";

export interface UserSessionPayload {
  userId: string;
  email: string;
  role: "ADMIN" | "CUSTOMER";
  name?: string | null;
}

const CUSTOMER_COOKIE_NAME = "shop_customer_jwt";

type CustomerSession = UserSessionPayload & { role: "CUSTOMER"; version?: number; verified?: boolean };

export async function signUserToken(payload: CustomerSession): Promise<string> {
  if (payload.role !== "CUSTOMER") throw new Error("Customer role is required");
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("14d")
    .sign(sessionSecret);
}

export async function verifyUserToken(token: string): Promise<CustomerSession | null> {
  try {
    const { payload } = await jwtVerify(token, sessionSecret, {
      algorithms: ["HS256"],
      maxTokenAge: "14d",
      requiredClaims: ["iat", "exp", "userId", "email", "role"],
    });
    if (payload.aud !== undefined || typeof payload.userId !== "string" || !payload.userId ||
        typeof payload.email !== "string" || !payload.email ||
        payload.role !== "CUSTOMER") {
      return null;
    }
    return {
      userId: payload.userId,
      email: payload.email,
      role: payload.role,
      version: typeof payload.version === "number" ? payload.version : undefined,
      name: typeof payload.name === "string" ? payload.name : null,
    };
  } catch {
    return null;
  }
}

export async function getCurrentAdmin(permission?: Permission) {
  const token = (await cookies()).get(STAFF_COOKIE)?.value;
  try {
    return await readStaffSession(token, permission);
  } catch {
    return null;
  }
}

export async function requireAdminPage(path: string, permission: Permission) {
  const staff = await getCurrentAdmin();
  if (!staff) redirect(`/admin/login?from=${encodeURIComponent(path)}`);
  if (!staff.permissions.includes(permission)) notFound();
  return staff;
}

export async function setStaffChallengeCookie(token: string) {
  const store = await cookies();
  store.set(CHALLENGE_COOKIE, token, staffCookieOptions(CHALLENGE_SECONDS));
}

function staffCookieOptions(maxAge: number) {
  return { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", maxAge };
}

export async function getCurrentCustomer(): Promise<CustomerSession | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(CUSTOMER_COOKIE_NAME)?.value;
  if (!token) return null;
  const session = await verifyUserToken(token);
  if (!session || session.version === undefined) return null;
  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { email: true, role: true, name: true, updatedAt: true, emailVerifiedAt: true },
  });
  if (!user || user.email !== session.email || user.role !== "CUSTOMER" ||
      user.updatedAt.getTime() !== session.version) return null;
  return { ...session, name: user.name, verified: !!user.emailVerifiedAt };
}

export async function setAdminSessionCookie(token: string) {
  await clearAdminSessionCookie();
  (await cookies()).set(STAFF_COOKIE, token, staffCookieOptions(SESSION_SECONDS));
}

export async function setCustomerSessionCookie(token: string) {
  const cookieStore = await cookies();
  cookieStore.set(CUSTOMER_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 14,
  });
}

export async function clearAdminSessionCookie() {
  const cookieStore = await cookies();
  cookieStore.delete(STAFF_COOKIE);
  cookieStore.delete(CHALLENGE_COOKIE);
  cookieStore.delete(ADMIN_COOKIE_NAME);
  cookieStore.delete(LEGACY_ADMIN_COOKIE_NAME);
}

export async function clearCustomerSessionCookie() {
  const cookieStore = await cookies();
  cookieStore.delete(CUSTOMER_COOKIE_NAME);
}
