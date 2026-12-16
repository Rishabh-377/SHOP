import Link from "next/link";
import { requireAdminPage } from "@/lib/auth";

export default async function PreviewShell({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  await requireAdminPage("/admin/settings/branding/preview-shell", "settings.write");
  const { mode } = await searchParams;
  return <main className="space-y-4 p-4 sm:p-7">
    <h1 className="text-2xl font-semibold">Storefront draft preview</h1>
    <nav aria-label="Preview mode" className="flex flex-wrap gap-4 underline">
      <Link href="/admin/settings/branding">Return to editor</Link>
      <Link href="?mode=desktop" aria-current={!mode || mode === "desktop" ? "page" : undefined}>Desktop</Link>
      <Link href="?mode=mobile" aria-current={mode === "mobile" ? "page" : undefined}>Mobile</Link>
      <Link href="?mode=reduced" aria-current={mode === "reduced" ? "page" : undefined}>Reduced motion</Link>
    </nav>
    <iframe key={mode} title="Private storefront preview" sandbox="allow-same-origin allow-scripts"
      className={mode === "mobile" ? "mx-auto block h-[76vh] w-full max-w-[390px] rounded-xl border" : "h-[76vh] w-full rounded-xl border"}
      src={"/admin/settings/branding/preview" + (mode === "reduced" ? "?motion=reduced" : "")} />
  </main>;
}
