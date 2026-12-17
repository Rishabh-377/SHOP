"use client";

import { useActionState, useState, useTransition } from "react";
import Image from "next/image";
import { storefrontProfileSchema, type StorefrontProfile } from "@/lib/storefront-profile";
import { saveBrandDraft, uploadBrandAsset } from "./actions";

type Asset = { id: string; width: number; height: number };
const steps = ["Identity", "Appearance", "Homepage", "Navigation and footer", "Policies and SEO"] as const;
const motionLabels = {
  hero: "Hero entrance and scroll",
  horizontal: "Scroll-driven collection",
  marquee: "Moving marquee",
  accents: "Decorative accents and reveals",
  pointer: "Pointer effects on fine pointers",
} as const;
const assetUrl = (id: string) => "/admin/settings/branding/assets/" + id;

export function BrandEditor({ initial, version, initialAssets }: { initial: StorefrontProfile; version: number; initialAssets: Asset[] }) {
  const [profile, setProfile] = useState(initial);
  const [acknowledgedVersion, acknowledgeVersion] = useState(version);
  const [step, setStep] = useState<(typeof steps)[number]>(steps[0]);
  const [assets, setAssets] = useState(initialAssets);
  const [notice, setNotice] = useState("");
  const [working, start] = useTransition();
  const [saved, save, saving] = useActionState(async (previous: Awaited<ReturnType<typeof saveBrandDraft>>, form: FormData) => {
    const result = await saveBrandDraft(previous, form);
    if (result?.version !== undefined) acknowledgeVersion(result.version);
    return result;
  }, null);

  const set = <Key extends keyof StorefrontProfile>(key: Key, value: StorefrontProfile[Key]) =>
    setProfile(current => ({ ...current, [key]: value }));
  const field = (label: string, value: string, change: (value: string) => void, multiline = false) =>
    <label className="grid gap-1 text-sm font-medium">{label}
      {multiline ? <textarea value={value} onChange={event => change(event.target.value)} className="min-h-24 rounded border p-2 font-normal" /> :
      <input value={value} onChange={event => change(event.target.value)} className="rounded border p-2 font-normal" />}
    </label>;
  const artwork = (label: string, value: { id: string; alt: string } | null, change: (value: { id: string; alt: string } | null) => void) =>
    <fieldset className="space-y-2 rounded border p-3"><legend className="text-sm font-medium">{label}</legend>
      <label className="grid gap-1 text-sm">Image from library
        <select value={value?.id ?? ""} onChange={event => change(event.target.value ? { id: event.target.value, alt: value?.alt ?? "" } : null)} className="rounded border p-2">
          <option value="">Use default or omit</option>
          {assets.map((asset, index) => <option key={asset.id} value={asset.id}>Image {index + 1} · {asset.width} × {asset.height}</option>)}
        </select>
      </label>
      {value && field("Alternative text", value.alt, alt => change({ ...value, alt }))}
    </fieldset>;

  function exportProfile() {
    const parsed = storefrontProfileSchema.safeParse(profile);
    if (!parsed.success) { setNotice("Check the profile before exporting."); return; }
    const url = URL.createObjectURL(new Blob([JSON.stringify(parsed.data, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "shop-storefront-profile-v1.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function importProfile(file?: File) {
    if (!file || file.size > 30_000) { setNotice("Select a profile JSON under 30 KB."); return; }
    try {
      const data = storefrontProfileSchema.parse(JSON.parse(await file.text()));
      const available = new Set(assets.map(asset => asset.id));
      const local = (item: { id: string; alt: string } | null) => item && available.has(item.id) ? item : null;
      setProfile({ ...data, logo: local(data.logo), favicon: available.has(data.favicon ?? "") ? data.favicon : null,
        hero: data.hero.filter(item => available.has(item.id)), story: { ...data.story, image: local(data.story.image) },
        socialImage: local(data.socialImage) });
      setNotice("Profile loaded. Relink missing images and save a draft before previewing.");
    } catch { setNotice("This file is not a supported storefront profile."); }
  }

  return <div className="grid gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(15rem,1fr)]">
    <form action={save} className="space-y-5 rounded-2xl border bg-white p-4 sm:p-6">
      <div className="flex flex-wrap gap-2" aria-label="Brand setup steps">
        {steps.map(label => <button type="button" key={label} aria-pressed={step === label}
          className={step === label ? "rounded-full bg-slate-900 px-4 py-2 text-white" : "rounded-full border px-4 py-2"}
          onClick={() => setStep(label)}>{label}</button>)}
      </div>
      <input type="hidden" name="version" value={acknowledgedVersion} />
      <input type="hidden" name="profile" value={JSON.stringify(profile)} />
      {step === "Identity" && <div className="grid gap-3">
        {field("Store name", profile.name, value => set("name", value))}
        {field("Hero headline", profile.tagline, value => set("tagline", value))}
        {field("Description", profile.description, value => set("description", value), true)}
        {artwork("Logo", profile.logo, value => set("logo", value))}
        <label className="grid gap-1 text-sm">Favicon<select className="rounded border p-2" value={profile.favicon ?? ""}
          onChange={event => set("favicon", event.target.value || null)}>
          <option value="">Default</option>{assets.map((asset, index) => <option key={asset.id} value={asset.id}>Image {index + 1}</option>)}
        </select></label>
      </div>}
      {step === "Appearance" && <div className="grid gap-3">
        <label className="grid gap-1 text-sm">Typography
          <select className="rounded border p-2" value={profile.typography} onChange={event => set("typography", event.target.value === "system" ? "system" : "dm-sans")}>
            <option value="dm-sans">DM Sans Variable</option><option value="system">System sans serif</option>
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">{(["ink", "paper", "accent", "feature"] as const).map(key =>
          <label className="grid gap-1 capitalize" key={key}>{key}
            <input type="color" value={profile.colors[key]} onChange={event => set("colors", { ...profile.colors, [key]: event.target.value })} />
          </label>)}</div>
        <fieldset className="space-y-2"><legend className="text-sm font-semibold">Decorative motion</legend>
          {(["hero", "horizontal", "marquee", "accents", "pointer"] as const).map(key => <label className="flex items-center gap-2 capitalize" key={key}>
            <input type="checkbox" checked={profile.motion[key]} onChange={event => set("motion", { ...profile.motion, [key]: event.target.checked })} />{motionLabels[key]}
          </label>)}
        </fieldset>
      </div>}
      {step === "Homepage" && <div className="grid gap-3">
        {Array.from({ length: Math.min(profile.hero.length + 1, 3) }, (_, index) => <div key={index}>
          {artwork("Hero image " + (index + 1), profile.hero[index] ?? null, value => {
            const next = [...profile.hero];
            if (value) next[index] = value; else next.splice(index, 1);
            set("hero", next);
          })}
        </div>)}
        {field("Collection title", profile.collection.title, title => set("collection", { ...profile.collection, title }))}
        {field("Collection introduction", profile.collection.description, description => set("collection", { ...profile.collection, description }))}
        {field("Featured category slug", profile.collection.category, category => set("collection", { ...profile.collection, category }))}
        {field("Story headline", profile.story.title, title => set("story", { ...profile.story, title }))}
        {field("Story", profile.story.body, body => set("story", { ...profile.story, body }), true)}
        {field("Story link", profile.story.link, link => set("story", { ...profile.story, link }))}
        {artwork("Story image", profile.story.image, value => set("story", { ...profile.story, image: value }))}
        {field("Marquee message", profile.marquee, value => set("marquee", value))}
      </div>}
      {step === "Navigation and footer" && <div className="grid gap-3">
        {field("Announcement", profile.announcement, value => set("announcement", value))}
        {field("Footer message", profile.footer, value => set("footer", value), true)}
        {field("Support email", profile.supportEmail, value => set("supportEmail", value))}
        {field("Contact details", profile.contact, value => set("contact", value), true)}
        {field("Public address", profile.address, value => set("address", value), true)}
        {(["navigation", "social"] as const).map(kind => <fieldset className="grid gap-2 rounded border p-3" key={kind}>
          <legend className="capitalize">{kind} links</legend>
          {profile[kind].map((item, index) => <div className="grid gap-2 border-b pb-3" key={index}>
            {field("Link title", item.label, label => set(kind, profile[kind].map((link, i) => i === index ? { ...link, label } : link)))}
            {field("Destination", item.href, href => set(kind, profile[kind].map((link, i) => i === index ? { ...link, href } : link)))}
            <button className="justify-self-start underline" type="button" onClick={() => set(kind, profile[kind].filter((_, i) => i !== index))}>Remove link</button>
          </div>)}
          <button className="justify-self-start rounded border px-3 py-2" type="button" disabled={profile[kind].length >= 5}
            onClick={() => set(kind, [...profile[kind], { label: "", href: "" }])}>Add {kind} link</button>
        </fieldset>)}
      </div>}
      {step === "Policies and SEO" && <div className="grid gap-3">
        {(["shipping", "returns", "privacy", "terms"] as const).map(key => <div key={key}>
          {field(key[0].toUpperCase() + key.slice(1) + " policy", profile.policies[key], value =>
            set("policies", { ...profile.policies, [key]: value }), true)}
        </div>)}
        {field("Search title", profile.seo.title, title => set("seo", { ...profile.seo, title }))}
        {field("Search description", profile.seo.description, description => set("seo", { ...profile.seo, description }))}
        {artwork("Social sharing image", profile.socialImage, value => set("socialImage", value))}
      </div>}
      <div className="flex flex-wrap items-center gap-4">
        <button type="submit" className="rounded bg-slate-900 px-4 py-2.5 text-white" disabled={saving}>{saving ? "Saving…" : "Save draft"}</button>
        <p className="text-sm text-slate-600">Preview uses the last saved draft.</p>
        <button type="button" className="text-sm underline" onClick={() => window.location.reload()}>Reload saved draft</button>
      </div>
      {saved?.error && <p role="alert" className="text-sm text-red-800">{saved.error}</p>}
      {saved?.message && <p role="status" className="text-sm">{saved.message}</p>}
    </form>
    <aside className="space-y-5 rounded-2xl border bg-white p-4 sm:p-6">
      <div className="space-y-3"><h2 className="text-lg font-semibold">Image library</h2>
        <p className="text-sm">JPEG, PNG or WebP, up to 768 KiB. New images stay private until published.</p>
        <form action={form => start(async () => {
          const result = await uploadBrandAsset(form);
          if (result.image) {
            const asset = result.image;
            setAssets(current => current.some(item => item.id === asset.id) ? current : [...current, asset]);
            setNotice("Image added to the private library.");
          } else setNotice(result.error ?? "Image could not be added.");
        })} className="grid gap-2">
          <label className="grid gap-1 text-sm">Choose image<input name="asset" type="file" accept="image/jpeg,image/png,image/webp" required /></label>
          <button type="submit" disabled={working} className="rounded border px-3 py-2">{working ? "Uploading…" : "Upload image"}</button>
        </form>
        <ul className="grid grid-cols-3 gap-2">{assets.map((asset, index) => <li key={asset.id}>
          <Image src={assetUrl(asset.id)} alt={"Library image " + (index + 1)} width={96} height={96} unoptimized className="aspect-square w-full rounded object-cover" />
          <span className="text-xs">Image {index + 1}</span>
        </li>)}</ul>
      </div>
      <div className="space-y-3 border-t pt-4"><h2 className="text-lg font-semibold">Portable profile</h2>
        <button type="button" onClick={exportProfile} className="rounded border px-3 py-2">Export profile JSON</button>
        <label className="grid gap-2 text-sm">Import profile JSON<input type="file" accept=".json,application/json"
          onChange={event => void importProfile(event.target.files?.[0])} /></label>
        {notice && <p role="status" className="text-sm">{notice}</p>}
      </div>
    </aside>
  </div>;
}
