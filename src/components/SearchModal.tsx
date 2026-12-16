"use client";

import { catalogImage } from "@/lib/catalog-images";
import { useModalFocus } from "@/components/storefront/useModalFocus";
import { useState, useEffect, useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import { Search, X, Loader2, ArrowRight } from "lucide-react";
import { formatMoney } from "@/lib/money";

interface SearchProduct {
  id: string;
  title: string;
  slug: string;
  priceInCents: number;
  currency?: string;
  imageUrl: string;
  category?: { name: string };
}

export function SearchModal({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchProduct[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setQuery("");
      setResults([]);
      return;
    }

  }, [isOpen]);
  const dialog = useRef<HTMLDivElement>(null);
  useModalFocus(dialog, isOpen, onClose);

  useEffect(() => {
    if (!query.trim()) {
      setResults([]);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setIsLoading(true);
      try {
        const res = await fetch(`/api/products?search=${encodeURIComponent(query)}`, { signal: controller.signal });
        const data = await res.json();
        if (res.ok && Array.isArray(data)) {
          setResults(data.slice(0, 5));
        }
      } catch (err) {
        if (!controller.signal.aborted) setResults([]);
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }, 250);

    return () => { controller.abort(); clearTimeout(timer); };
  }, [query]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-20 px-4">
      {/* Backdrop */}
      <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={onClose} />

      {/* Search Dialog Box */}
      <div ref={dialog} role="dialog" aria-label="Search catalog" aria-modal="true" tabIndex={-1} className="relative w-full max-w-2xl bg-[var(--shop-paper)] rounded-3xl shadow-2xl border border-slate-200/80 overflow-hidden z-10">
        <div className="p-4 border-b border-slate-100 flex items-center gap-3">
          <Search className="w-5 h-5 text-slate-400" />
          <input
            aria-label="Search catalog products"
            maxLength={80}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search products, materials, electronics, apparel..."
            className="w-full text-base text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          <button type="button" aria-label="Close search" className="min-h-11 px-2" onClick={onClose}><X size={20} /></button>
          {query && (
            <button
              type="button"
              aria-label="Clear search" onClick={() => setQuery("")}
              className="p-1 rounded-full text-slate-400 hover:text-slate-700"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Results Stream */}
        <div className="p-4 max-h-[60vh] overflow-y-auto">
          {isLoading ? (
            <div className="py-12 text-center text-slate-400 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
              <span className="text-xs">Searching catalog...</span>
            </div>
          ) : results.length > 0 ? (
            <ul className="divide-y divide-slate-100">
              {results.map((product) => (
                <li key={product.id}>
                  <Link
                    href={`/products/${product.slug || product.id}`}
                    onClick={onClose}
                    className="py-3 px-3 rounded-2xl hover:bg-slate-50 flex items-center justify-between gap-4 transition-colors group"
                  >
                    <div className="flex items-center gap-3.5">
                      <div className="relative h-12 w-12 rounded-xl bg-slate-100 overflow-hidden flex-shrink-0">
                        <Image
                          src={catalogImage("", product.imageUrl)}
                          alt={product.title}
                          fill
                          sizes="48px"
                          className="object-cover object-center"
                        />
                      </div>
                      <div>
                        <h4 className="text-sm font-semibold text-slate-900 group-hover:text-indigo-600 transition-colors">
                          {product.title}
                        </h4>
                        <span className="text-xs font-bold text-slate-500">
                          {formatMoney(product.priceInCents, product.currency ?? "usd")}
                        </span>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-indigo-600 group-hover:translate-x-0.5 transition-all" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : query ? (
            <div className="py-10 text-center text-xs text-slate-400">
              No products found matching &ldquo;{query}&rdquo;. Try another term.
            </div>
          ) : (
            <div className="py-8 text-center text-xs text-slate-400">
              Type keywords above to discover precision-crafted items.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
