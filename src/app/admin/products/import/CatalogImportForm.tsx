"use client";

import { useActionState, useState } from "react";
import { reviewCatalogImport } from "./actions";

export function CatalogImportForm() {
  const [csv, setCsv] = useState("");
  const [mode, setMode] = useState<"create" | "update">("create");
  const [error, setError] = useState("");
  const [form, submit, busy] = useActionState(reviewCatalogImport, null);
  async function read(file?: File) {
    setCsv("");
    setError("");
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".csv") || file.size > 128 * 1024) { setError("Choose a CSV file no larger than 128 KiB."); return; }
    try { setCsv(new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer())); }
    catch { setError("The CSV must use UTF-8 encoding."); }
  }
  return <div className="space-y-4">
    <label className="grid">CSV file<input type="file" accept=".csv,text/csv" onChange={event => void read(event.target.files?.[0])} /></label>
    <label className="grid">Import mode<select value={mode} onChange={event => setMode(event.target.value as "create" | "update")}>
      <option value="create">Create new listings</option><option value="update">Update matching listings</option>
    </select></label>
    <form action={submit}><input type="hidden" name="csv" value={csv} /><input type="hidden" name="mode" value={mode} />
      <button className="rounded bg-slate-900 px-4 py-2 text-white disabled:opacity-50" disabled={!csv || busy}>Preview CSV</button></form>
    {(error || form?.error) && <p role="alert">{error || form?.error}</p>}
    {!!form?.errors?.length && <ul role="alert" className="list-disc pl-6">{form.errors.map((issue, index) => <li key={index}>{issue}</li>)}</ul>}
    {form?.message && <p role="status">{form.message}</p>}
    {form?.preview && <section className="rounded border bg-white p-4">
      <h2 className="font-semibold">Review {form.rows?.length} records</h2>
      <ul className="max-h-64 overflow-y-auto">{form.rows?.map(row => <li key={row.sku}>{row.sku} · {row.title} · {row.price_minor} minor units</li>)}</ul>
      <form action={submit} className="mt-3"><input type="hidden" name="csv" value={csv} /><input type="hidden" name="mode" value={mode} />
        <input type="hidden" name="proof" value={form.preview} />
        <button className="rounded bg-slate-900 px-4 py-2 text-white" disabled={!csv || busy}>Confirm import</button>
      </form>
    </section>}
  </div>;
}
