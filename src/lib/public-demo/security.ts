import { createHash } from "node:crypto";
import { validatePublicDemo } from "../../../scripts/public-demo-config.cjs";

type Bucket = { count: number; until: number };
export function createDemoLimiter(maxKeys = 1000, limit = 90, windowMs = 60000) {
  const buckets = new Map<string, Bucket>();
  let global: Bucket = { count: 0, until: 0 };
  return (identity: string, now = Date.now()) => {
    if (now >= global.until) global = { count: 0, until: now + windowMs };
    if (++global.count > limit * 10) return false;
    const id = createHash("sha256").update(identity.slice(0, 256)).digest("hex");
    let bucket = buckets.get(id);
    if (!bucket || now >= bucket.until) {
      if (!bucket && buckets.size >= maxKeys) {
        for (const [key, value] of buckets) if (now >= value.until) buckets.delete(key);
        if (buckets.size >= maxKeys) return false;
      }
      bucket = { count: 0, until: now + windowMs };
      buckets.set(id, bucket);
    }
    return ++bucket.count <= limit;
  };
}
const limiter = createDemoLimiter();
const operations = createDemoLimiter(1000, 60);
let activeOperations = 0;
export async function runDemoOperation(request: Request, operation: () => Promise<Response>): Promise<Response> {
  const client = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ?? "anonymous";
  if (!operations(client) || activeOperations >= 12)
    return Response.json({ error: "Please try again later." }, { status: 429, headers: { "Retry-After": "60" } });
  activeOperations++;
  try { return await operation(); } finally { activeOperations--; }
}
export async function readDemoRequest(request: Request, timeoutMs = 3000): Promise<unknown> {
  const { origin } = validatePublicDemo();
  if (request.headers.get("origin") !== origin || request.headers.get("sec-fetch-site") === "cross-site" ||
      !request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))
    throw new DemoRequestError(403, "Request not allowed.");
  // The process-wide limit also bounds work when a proxy header is spoofed.
  const forwarded = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ?? "anonymous";
  if (!limiter(forwarded)) throw new DemoRequestError(429, "Please try again later.");
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > 16384) throw new DemoRequestError(413, "Request too large.");
  const reader = request.body?.getReader();
  if (!reader) throw new DemoRequestError(400, "Missing request body.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  const deadline = Date.now() + timeoutMs;
  while (true) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new DemoRequestError(408, "Request body timed out."));
        void reader.cancel().catch(() => {});
      }, Math.max(0, deadline - Date.now()));
    });
    let chunk: ReadableStreamReadResult<Uint8Array>;
    try { chunk = await Promise.race([reader.read(), timeout]); }
    finally { if (timer) clearTimeout(timer); }
    const { done, value } = chunk;
    if (done) break;
    size += value.byteLength;
    if (size > 16384) { void reader.cancel().catch(() => {}); throw new DemoRequestError(413, "Request too large."); }
    chunks.push(value);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new DemoRequestError(400, "Invalid JSON."); }
}
export class DemoRequestError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
