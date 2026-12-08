import { z } from "zod";

const isProductionRuntime =
  process.env.NODE_ENV === "production" &&
  process.env.NEXT_PHASE !== "phase-production-build";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),

  // Auth Security
  ADMIN_SECRET: z.string().min(8, "ADMIN_SECRET must be at least 8 characters long"),
  AUTH_SECRET: z
    .string()
    .min(16, "AUTH_SECRET must be at least 16 characters for cryptographic signing"),

  // Stripe configuration
  STRIPE_SECRET_KEY: z.string().min(1, "STRIPE_SECRET_KEY is required"),
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: z
    .string()
    .min(1, "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY is required"),
  STRIPE_WEBHOOK_SECRET: z.string().min(1, "STRIPE_WEBHOOK_SECRET is required"),

  // App URL
  NEXT_PUBLIC_APP_URL: z.string().url("NEXT_PUBLIC_APP_URL must be a valid URL"),

  // Logging
  LOG_LEVEL: z
    .enum(["debug", "info", "warn", "error"])
    .default(process.env.NODE_ENV === "production" ? "info" : "debug"),
});

export type Env = z.infer<typeof envSchema>;

function validateEnv(): Env {
  // Safe fallbacks for build time and local development
  const buildDefaults: Record<string, string> = {
    DATABASE_URL: "file:./dev.db",
    ADMIN_SECRET: "build_placeholder_admin_secret_123",
    AUTH_SECRET: "build_placeholder_jwt_signing_key_32bytes_long",
    STRIPE_SECRET_KEY: "sk_test_build_placeholder",
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_test_build_placeholder",
    STRIPE_WEBHOOK_SECRET: "whsec_build_placeholder",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
  };

  const isStrictProduction = isProductionRuntime && process.env.VERCEL_ENV === "production";

  const dataToParse = {
    NODE_ENV: process.env.NODE_ENV,
    DATABASE_URL: process.env.DATABASE_URL || (isStrictProduction ? undefined : buildDefaults.DATABASE_URL),
    ADMIN_SECRET: process.env.ADMIN_SECRET || (isStrictProduction ? undefined : buildDefaults.ADMIN_SECRET),
    AUTH_SECRET: process.env.AUTH_SECRET || (isStrictProduction ? undefined : buildDefaults.AUTH_SECRET),
    STRIPE_SECRET_KEY:
      process.env.STRIPE_SECRET_KEY || (isStrictProduction ? undefined : buildDefaults.STRIPE_SECRET_KEY),
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY:
      process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ||
      (isStrictProduction ? undefined : buildDefaults.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY),
    STRIPE_WEBHOOK_SECRET:
      process.env.STRIPE_WEBHOOK_SECRET ||
      (isStrictProduction ? undefined : buildDefaults.STRIPE_WEBHOOK_SECRET),
    NEXT_PUBLIC_APP_URL:
      process.env.NEXT_PUBLIC_APP_URL ||
      (isStrictProduction ? undefined : buildDefaults.NEXT_PUBLIC_APP_URL),
    LOG_LEVEL: process.env.LOG_LEVEL,
  };

  const result = envSchema.safeParse(dataToParse);

  if (!result.success) {
    console.error("❌ Invalid environment variables detected:", result.error.format());
    throw new Error("Invalid application environment configuration. See server logs for details.");
  }

  return result.data;
}

export const env = validateEnv();
