import { storefrontImage } from "@/lib/storefront-assets";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return storefrontImage((await params).id, true);
}
