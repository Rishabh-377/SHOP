"use server";

import { createHash } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { revalidatePath } from "next/cache";
import { staffMutationGuard } from "@/lib/staff-security";
import { getCurrentAdmin } from "@/lib/auth";
import { importCatalog, maxCatalogBytes, previewCatalog } from "@/lib/catalog-import";
import { sessionSecret } from "@/lib/session-secret";
import { takeLimit } from "@/lib/shared-rate-limit";

type State = { error?: string; errors?: string[]; preview?: string; message?: string; rows?: { sku: string; title: string; price_minor: number }[] } | null;
const audience = "shop-catalog-import";
const checksum = (content: string) => createHash("sha256").update(content).digest("hex");

export async function reviewCatalogImport(_state: State, form: FormData): Promise<State> {
  const staff = await getCurrentAdmin("products.write");
  const raw = form.get("csv");
  const mode = form.get("mode");
  const proof = form.get("proof");
  if (!staff || (mode !== "create" && mode !== "update") || typeof raw !== "string" || Buffer.byteLength(raw) > maxCatalogBytes ||
      (mode === "create" && !staff.permissions.includes("inventory.write")) ||
      !await takeLimit("catalog-import", staff.userId, 12, 300)) return { error: "Import unavailable or invalid file." };
  try {
    const digest = checksum(raw);
    if (typeof proof === "string" && proof) {
      const { payload } = await jwtVerify(proof, sessionSecret, { audience, subject: staff.userId, algorithms: ["HS256"],
        requiredClaims: ["exp", "iat"] });
      if (payload.digest !== digest || payload.mode !== mode || payload.ver !== staff.version || payload.sid !== staff.sessionId) {
        return { error: "The file or session changed. Preview the import again." };
      }
      const guard = mode === "create" ? staffMutationGuard(staff, "products.write", "inventory.write")
        : staffMutationGuard(staff, "products.write");
      const saved = await importCatalog(raw, mode, staff.userId, guard);
      if (saved.errors.length) return { errors: saved.errors };
      revalidatePath("/admin/products");
      revalidatePath("/");
      return { message: `${saved.count} product records applied.` };
    }
    const checked = await previewCatalog(raw, mode);
    if (checked.errors.length) return { errors: checked.errors };
    const preview = await new SignJWT({ digest, mode, ver: staff.version, sid: staff.sessionId }).setProtectedHeader({ alg: "HS256" })
      .setAudience(audience).setSubject(staff.userId).setIssuedAt().setExpirationTime("10m").sign(sessionSecret);
    return { rows: checked.rows.map(({ sku, title, price_minor }) => ({ sku, title, price_minor })), preview };
  } catch {
    return { error: "The import changed or could not be saved. Preview it again before confirming." };
  }
}
