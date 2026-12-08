"use client";

import { useState } from "react";
import { useCartStore } from "@/store/cartStore";
import type { CartProduct } from "@/types/cart";
import { ShoppingBag, Check, Plus, Minus } from "lucide-react";

interface AddToCartButtonProps {
  product: CartProduct;
}

export function AddToCartButton({ product }: AddToCartButtonProps) {
  const [quantity, setQuantity] = useState(1);
  const [isAdded, setIsAdded] = useState(false);
  const { addItem } = useCartStore();

  const isOutOfStock = product.inventoryCount <= 0;
  const maxAvailable = product.inventoryCount;

  const handleIncrement = () => {
    if (quantity < maxAvailable) {
      setQuantity((prev) => prev + 1);
    }
  };

  const handleDecrement = () => {
    if (quantity > 1) {
      setQuantity((prev) => prev - 1);
    }
  };

  const handleAddToCart = () => {
    if (isOutOfStock) return;

    addItem(product, quantity);
    setIsAdded(true);

    // Reset button feedback state after 1.5 seconds
    setTimeout(() => {
      setIsAdded(false);
    }, 1500);
  };

  return (
    <div className="space-y-4">
      {/* Quantity Selector */}
      {!isOutOfStock && (
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium text-slate-700">Quantity</span>
          <div className="flex items-center rounded-xl border border-slate-200 bg-slate-50 p-1">
            <button
              type="button"
              onClick={handleDecrement}
              disabled={quantity <= 1}
              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded-lg disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
              aria-label="Decrease quantity"
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="w-10 text-center text-sm font-semibold text-slate-900">
              {quantity}
            </span>
            <button
              type="button"
              onClick={handleIncrement}
              disabled={quantity >= maxAvailable}
              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded-lg disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
              aria-label="Increase quantity"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Add to Cart CTA */}
      <button
        type="button"
        disabled={isOutOfStock}
        onClick={handleAddToCart}
        className={`w-full flex items-center justify-center gap-2.5 rounded-xl py-4 px-6 text-center text-base font-semibold transition-all duration-200 shadow-md focus:outline-none focus:ring-2 focus:ring-slate-900 focus:ring-offset-2 ${
          isOutOfStock
            ? "bg-slate-200 text-slate-400 cursor-not-allowed shadow-none"
            : isAdded
            ? "bg-emerald-600 text-white"
            : "bg-slate-900 text-white hover:bg-slate-800 active:scale-[0.99]"
        }`}
      >
        {isOutOfStock ? (
          <span>Sold Out</span>
        ) : isAdded ? (
          <>
            <Check className="w-5 h-5 animate-in zoom-in-50" />
            <span>Added to Cart!</span>
          </>
        ) : (
          <>
            <ShoppingBag className="w-5 h-5" />
            <span>Add to Cart</span>
          </>
        )}
      </button>
    </div>
  );
}
