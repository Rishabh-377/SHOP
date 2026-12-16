import Link from "next/link";
import { requireAdminPage } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { defaultStorefront } from "@/lib/storefront-brand";
import { getStorefrontWorkspace } from "@/lib/storefront-publication";
import { readStorefrontProfile } from "@/lib/storefront-profile";
import { FreshCredentials } from "@/components/admin/FreshCredentials";
import { IdentityForm } from "@/components/IdentityForm";
import { BrandEditor } from "./BrandEditor";
import { updateBrandPublication } from "./actions";

export default async function BrandingPage() {
  await requireAdminPage("/admin/settings/branding", "settings.write");
  const [workspace, defaults, assets, revisions] = await Promise.all([
    getStorefrontWorkspace(), defaultStorefront(),
    prisma.storefrontAsset.findMany({ select: { id: true, height: true, width: true }, orderBy: { createdAt: "asc" }, take: 48 }),
    prisma.storefrontRevision.findMany({ orderBy: { createdAt: "desc" }, take: 20, select: { id: true, createdAt: true, actor: true, payload: true } }),
  ]);
  const draft = readStorefrontProfile(workspace?.draft) ?? defaults;
  const version = workspace?.version ?? 0;
  return <main className="mx-auto w-full max-w-7xl space-y-7 px-4 py-7 sm:px-8">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div><p className="text-sm">Settings / Brand</p><h1 className="text-3xl font-semibold">Storefront studio</h1></div>
      <Link href="/admin/settings/branding/preview-shell" className="rounded-full bg-slate-900 px-4 py-2 text-white">Preview saved draft</Link>
    </div>
    <BrandEditor key={workspace?.publishedId ?? "draft"} initial={draft} version={version} initialAssets={assets} />
    <div className="grid gap-6 md:grid-cols-2">
      <section className="rounded-xl border bg-white p-5"><h2 className="mb-3 text-xl font-semibold">Publication</h2>
        <IdentityForm action={updateBrandPublication} submit="Apply publication">
          <input type="hidden" name="version" value={version} />
          <label className="grid">Operation<select className="rounded border p-2" name="operation">
            <option value="publish">Publish saved draft</option><option value="restore">Restore selected revision</option>
            <option value="reset">Reset to approved default</option>
          </select></label>
          <label className="grid">Revision<select className="rounded border p-2" name="revision">
            <option value="">Choose for restore</option>{revisions.map(revision =>
              <option key={revision.id} value={revision.id}>{revision.createdAt.toISOString()} · {readStorefrontProfile(revision.payload)?.name ?? "Approved default"}</option>)}
          </select></label>
          <FreshCredentials />
        </IdentityForm>
      </section>
      <section className="rounded-xl border bg-white p-5"><h2 className="mb-3 text-xl font-semibold">Revision history</h2>
        {revisions.length === 0 && <p>No published revisions yet.</p>}
        <ul className="divide-y">{revisions.map(revision => <li className="py-2" key={revision.id}>
          <p>{readStorefrontProfile(revision.payload)?.name ?? "Approved default"}{workspace?.publishedId === revision.id && " · Published"}</p>
          <p className="text-xs">{revision.createdAt.toISOString()} · Staff {revision.actor}</p>
        </li>)}</ul>
      </section>
    </div>
  </main>;
}
