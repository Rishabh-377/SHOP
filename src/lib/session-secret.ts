const authSecret = process.env.AUTH_SECRET;

if (!authSecret && process.env.NODE_ENV === "production") {
  throw new Error("AUTH_SECRET must be set in production");
}

export const sessionSecret = new TextEncoder().encode(
  authSecret || "dev-only-jwt-signing-key-not-for-production"
);
