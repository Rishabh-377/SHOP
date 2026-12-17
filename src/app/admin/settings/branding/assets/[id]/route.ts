import { getCurrentAdmin } from "@/lib/auth";
import { storefrontImage } from "@/lib/storefront-assets";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!await getCurrentAdmin("settings.write")) return new Response(null, { status: 404 });
  return storefrontImage((await params).id, false);
}
