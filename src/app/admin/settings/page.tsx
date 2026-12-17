import Link from "next/link";
import { requireAdminPage } from "@/lib/auth";
import { getMerchantSettings } from "@/lib/merchant-settings";
import { MerchantSettingsForm } from "./MerchantSettingsForm";

export default async function SettingsPage() {
  await requireAdminPage("/admin/settings", "settings.write");
  const settings = await getMerchantSettings();
  return <main className="w-full max-w-4xl space-y-5 p-5 sm:p-9">
    <h1 className="text-3xl font-semibold">Store settings</h1>
    <p>General settings supply storefront defaults. Manage the published design in the storefront studio.</p>
    <Link href="/admin/settings/branding" className="block underline">Storefront studio</Link>
    <Link href="/admin/settings/india" className="underline">Indian commerce, tax and shipping</Link>
    <MerchantSettingsForm settings={settings} />
  </main>;
}
