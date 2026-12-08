"use client";

import { useTransition } from "react";
import { toggleProductActive, deleteProduct } from "@/app/admin/actions";
import { Trash2, Loader2, Eye, EyeOff } from "lucide-react";

interface ProductRowActionsProps {
  productId: string;
  productTitle: string;
  isActive: boolean;
}

export function ProductRowActions({
  productId,
  productTitle,
  isActive,
}: ProductRowActionsProps) {
  const [isPending, startTransition] = useTransition();

  const handleToggleActive = () => {
    startTransition(async () => {
      const res = await toggleProductActive(productId);
      if (res.error) {
        alert(res.error);
      }
    });
  };

  const handleDelete = () => {
    if (confirm(`Are you sure you want to permanently delete "${productTitle}"? If it has historical order references, archive it instead.`)) {
      startTransition(async () => {
        const res = await deleteProduct(productId);
        if (res.error) {
          alert(res.error);
        }
      });
    }
  };

  return (
    <div className="inline-flex items-center gap-1">
      {/* Archive / Restore Toggle */}
      <button
        type="button"
        disabled={isPending}
        onClick={handleToggleActive}
        className={`p-1.5 rounded-lg transition-colors ${
          isActive
            ? "text-slate-400 hover:text-amber-600 hover:bg-amber-50"
            : "text-amber-600 hover:text-emerald-600 hover:bg-emerald-50"
        } disabled:opacity-50`}
        title={isActive ? "Archive Product (Hide from storefront)" : "Restore Product (Show on storefront)"}
        aria-label={isActive ? `Archive ${productTitle}` : `Restore ${productTitle}`}
      >
        {isActive ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>

      {/* Delete Button */}
      <button
        type="button"
        disabled={isPending}
        onClick={handleDelete}
        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors disabled:opacity-50"
        title="Permanently Delete Product"
        aria-label={`Delete ${productTitle}`}
      >
        {isPending ? (
          <Loader2 className="w-4 h-4 animate-spin text-red-600" />
        ) : (
          <Trash2 className="w-4 h-4" />
        )}
      </button>
    </div>
  );
}
