import { SignJWT } from "jose/jwt/sign";
import { jwtVerify } from "jose/jwt/verify";
import { sessionSecret } from "./session-secret";

export const ADMIN_COOKIE_NAME = "shop_admin_session_v2";
export const LEGACY_ADMIN_COOKIE_NAME = "shop_admin_jwt";
export const ADMIN_SESSION_SECONDS = 8 * 60 * 60;

const issuer = "shop";
const audience = "shop-admin-v2";

interface AdminSession {
  userId: string;
  email: string;
  role: "ADMIN";
  version: number;
}

export async function signAdminToken(session: AdminSession) {
  if (session.role !== "ADMIN") throw new Error("Admin role is required");

  return new SignJWT({ email: session.email, role: session.role, ver: session.version })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(issuer)
    .setAudience(audience)
    .setSubject(session.userId)
    .setIssuedAt()
    .setExpirationTime(`${ADMIN_SESSION_SECONDS}s`)
    .sign(sessionSecret);
}

export async function verifyAdminToken(token: string): Promise<AdminSession | null> {
  try {
    const { payload } = await jwtVerify(token, sessionSecret, {
      algorithms: ["HS256"],
      issuer,
      audience,
      requiredClaims: ["sub", "iat", "exp", "email", "role", "ver"],
      maxTokenAge: ADMIN_SESSION_SECONDS,
    });
    if (!payload.sub || typeof payload.email !== "string" || !payload.email || payload.role !== "ADMIN" || typeof payload.ver !== "number" || !Number.isSafeInteger(payload.ver) || payload.ver < 0) {
      return null;
    }
    return { userId: payload.sub, email: payload.email, role: payload.role, version: payload.ver };
  } catch {
    return null;
  }
}
