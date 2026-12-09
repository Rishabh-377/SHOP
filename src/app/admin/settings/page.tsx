import { requireAdminPage } from "@/lib/auth";
import { getMerchantSettings } from "@/lib/merchant-settings";
import { MerchantSettingsForm } from "./MerchantSettingsForm";

export default async function SettingsPage() {
  await requireAdminPage("/admin/settings", "settings.write");
  const settings = await getMerchantSettings();
  return <main className="w-full max-w-4xl space-y-5 p-5 sm:p-9">
    <h1 className="text-3xl font-semibold">Store settings</h1>
    <p>Branding and policies appear publicly. Checkout uses US shipping and USD.</p>
    <MerchantSettingsForm settings={settings} />
  </main>;
}
