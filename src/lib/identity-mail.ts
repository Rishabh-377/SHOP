import { randomUUID } from "node:crypto";
import { lstat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { localCommercialDemo } from "./local-demo-mode";
import { logger } from "./logger";

function allowsCapture() {
  return process.env.NODE_ENV !== "production" ||
    (process.env.SHOP_PRIVATE_DEMO_MAIL === "1" && localCommercialDemo());
}

function applicationOrigin() {
  const url = new URL(process.env.NEXT_PUBLIC_APP_URL || "http://127.0.0.1:3000");
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (url.username || url.password || (url.protocol !== "https:" &&
      !(allowsCapture() && loopback && url.protocol === "http:"))) {
    throw new Error("Identity mail requires a trusted application origin.");
  }
  return url.origin;
}

export function identityLink(route: "/verify-email" | "/reset-password", token: string) {
  const url = new URL(route, applicationOrigin());
  url.hash = token;
  return url.href;
}

export async function sendIdentityMail(to: string, subject: string, text: string) {
  if (process.env.SHOP_ENV === "public-demo" || process.env.SHOP_PUBLIC_DEMO === "1") return false;
  try {
    if (process.env.SHOP_MAIL_TRANSPORT === "capture" && allowsCapture()) {
      const directory = process.env.SHOP_MAIL_CAPTURE_DIRECTORY;
      if (!directory) throw new Error("Capture directory not configured");
      const stats = await lstat(directory);
      if (!stats.isDirectory() || stats.uid !== process.getuid?.() || (stats.mode & 0o077)) {
        throw new Error("Capture directory must be owner-only");
      }
      if (!to.endsWith("@example.test")) throw new Error("Capture accepts synthetic recipients only");
      await writeFile(join(directory, `${randomUUID()}.json`), JSON.stringify({ to, subject, text }),
        { flag: "wx", mode: 0o600 });
      return true;
    }
    if (process.env.SHOP_MAIL_TRANSPORT !== "https") throw new Error("Mail transport unavailable");
    const url = new URL(process.env.SHOP_MAIL_ENDPOINT ?? "");
    const token = process.env.SHOP_MAIL_AUTH_TOKEN;
    const from = process.env.SHOP_MAIL_FROM;
    if (url.protocol !== "https:" || url.username || url.password || !token || !from) {
      throw new Error("Mail transport not configured");
    }
    const response = await fetch(url, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(7000),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ from, to, subject, text }),
    });
    if (!response.ok) throw new Error("Mail delivery rejected");
    return true;
  } catch {
    logger.warn("identity_mail_delivery_failed");
    return false;
  }
}
