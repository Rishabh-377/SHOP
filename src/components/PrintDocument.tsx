"use client";

export function PrintDocument() {
  return <button type="button" className="rounded bg-slate-900 px-4 py-2 text-white print:hidden"
    onClick={() => window.print()}>Print or save as PDF</button>;
}
