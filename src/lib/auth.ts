import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";

export interface UserSessionPayload {
  userId: string;
  email: string;
  role: "ADMIN" | "CUSTOMER";
  name?: string | null;
}

const ADMIN_COOKIE_NAME = "shop_admin_jwt";
const CUSTOMER_COOKIE_NAME = "shop_customer_jwt";
const authSecret = process.env.AUTH_SECRET;
if (!authSecret && process.env.NODE_ENV === "production") {
  throw new Error("AUTH_SECRET must be set in production");
}
const JWT_SECRET = new TextEncoder().encode(
  authSecret || "dev-only-jwt-signing-key-not-for-production"
);

/**
 * Sign a token for any user (Admin or Customer)
 */
export async function signUserToken(payload: UserSessionPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("14d")
    .sign(JWT_SECRET);
}

/**
 * Verify token
 */
export async function verifyUserToken(token: string): Promise<UserSessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET);
    return {
      userId: payload.userId as string,
      email: payload.email as string,
      role: payload.role as "ADMIN" | "CUSTOMER",
      name: (payload.name as string) || null,
    };
  } catch {
    return null;
  }
}

// Backwards compatibility for Admin
export const signAdminToken = (payload: any) => signUserToken({ ...payload, role: "ADMIN" });
export const verifyAdminToken = async (token: string) => {
  const verified = await verifyUserToken(token);
  return verified && verified.role === "ADMIN" ? verified : null;
};

export async function getCurrentAdmin(): Promise<UserSessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_COOKIE_NAME)?.value;
  if (!token) return null;
  return verifyAdminToken(token);
}

export async function getCurrentCustomer(): Promise<UserSessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(CUSTOMER_COOKIE_NAME)?.value;
  if (!token) return null;
  return verifyUserToken(token);
}

export async function setAdminSessionCookie(token: string) {
  const cookieStore = await cookies();
  cookieStore.set(ADMIN_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 14,
  });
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
  cookieStore.delete(ADMIN_COOKIE_NAME);
}

export async function clearCustomerSessionCookie() {
  const cookieStore = await cookies();
  cookieStore.delete(CUSTOMER_COOKIE_NAME);
}
