type LogLevel = "debug" | "info" | "warn" | "error";

const LOG_LEVELS: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

function getCurrentLogLevel(): LogLevel {
  const level = (process.env.LOG_LEVEL || (process.env.NODE_ENV === "production" ? "info" : "debug")) as LogLevel;
  return LOG_LEVELS[level] !== undefined ? level : "info";
}

interface LogPayload {
  level: LogLevel;
  message: string;
  timestamp: string;
  environment: string;
  context?: Record<string, unknown>;
  error?: {
    message: string;
    stack?: string;
    code?: string;
  };
}

const SENSITIVE_KEYS = [
  "password",
  "passwordHash",
  "token",
  "jwt",
  "secret",
  "cardNumber",
  "cvc",
  "cvv",
  "apiKey",
  "authorization",
  "cookie",
  "sessionId",
  "creditCard",
  "ssn",
  "stripeKey",
];

function sanitizeData(data: unknown): unknown {
  if (!data || typeof data !== "object") return data;

  if (Array.isArray(data)) {
    return data.map(sanitizeData);
  }

  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
    if (SENSITIVE_KEYS.some((s) => key.toLowerCase().includes(s.toLowerCase()))) {
      sanitized[key] = "[REDACTED]";
    } else if (typeof value === "string" && value.length > 500) {
      sanitized[key] = value.substring(0, 500) + "...[TRUNCATED]";
    } else if (typeof value === "object" && value !== null) {
      sanitized[key] = sanitizeData(value);
    } else {
      sanitized[key] = value;
    }
  }
  return sanitized;
}

function shouldLog(level: LogLevel): boolean {
  const currentLevel = getCurrentLogLevel();
  return LOG_LEVELS[level] >= LOG_LEVELS[currentLevel];
}

function emitLog(level: LogLevel, message: string, context?: Record<string, unknown>, err?: Error) {
  if (!shouldLog(level)) return;

  const payload: LogPayload = {
    level,
    message,
    timestamp: new Date().toISOString(),
    environment: process.env.SHOP_ENV || process.env.VERCEL_ENV || process.env.NODE_ENV || "development",
    context: context ? (sanitizeData(context) as Record<string, unknown>) : undefined,
    error: err
      ? {
          message: err.message,
          stack: process.env.NODE_ENV === "development" ? err.stack : undefined,
        }
      : undefined,
  };

  const output = JSON.stringify(payload);
  if (level === "error") {
    console.error(output);
  } else if (level === "warn") {
    console.warn(output);
  } else {
    console.log(output);
  }
}

export const logger = {
  info: (message: string, context?: Record<string, unknown>) =>
    emitLog("info", message, context),
  warn: (message: string, context?: Record<string, unknown>, error?: Error) =>
    emitLog("warn", message, context, error),
  error: (message: string, context?: Record<string, unknown>, error?: Error) =>
    emitLog("error", message, context, error),
  debug: (message: string, context?: Record<string, unknown>) =>
    emitLog("debug", message, context),
};
