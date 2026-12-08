"use client";

import { useTransition } from "react";
import { deleteProduct } from "@/app/admin/actions";
import { Trash2, Loader2 } from "lucide-react";

interface DeleteProductButtonProps {
  productId: string;
  productTitle: string;
}

export function DeleteProductButton({
  productId,
  productTitle,
}: DeleteProductButtonProps) {
  const [isPending, startTransition] = useTransition();

  const handleDelete = () => {
    if (confirm(`Are you sure you want to delete "${productTitle}" from the catalog?`)) {
      startTransition(async () => {
        const res = await deleteProduct(productId);
        if (res.error) {
          alert(res.error);
        }
      });
    }
  };

  return (
    <button
      type="button"
      disabled={isPending}
      onClick={handleDelete}
      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors disabled:opacity-50"
      title="Delete Product"
      aria-label={`Delete ${productTitle}`}
    >
      {isPending ? (
        <Loader2 className="w-4 h-4 animate-spin text-red-600" />
      ) : (
        <Trash2 className="w-4 h-4" />
      )}
    </button>
  );
}
