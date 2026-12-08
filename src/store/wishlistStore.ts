import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { CartProduct } from "@/types/cart";

interface WishlistState {
  items: CartProduct[];
  addItem: (product: CartProduct) => void;
  removeItem: (productId: string) => void;
  isInWishlist: (productId: string) => boolean;
  clearWishlist: () => void;
}

export const useWishlistStore = create<WishlistState>()(
  persist(
    (set, get) => ({
      items: [],

      addItem: (product: CartProduct) => {
        const current = get().items;
        if (!current.some((i) => i.id === product.id)) {
          set({ items: [...current, product] });
        }
      },

      removeItem: (productId: string) => {
        set({ items: get().items.filter((i) => i.id !== productId) });
      },

      isInWishlist: (productId: string) => {
        return get().items.some((i) => i.id === productId);
      },

      clearWishlist: () => set({ items: [] }),
    }),
    {
      name: "shop-wishlist-storage",
      storage: createJSONStorage(() => localStorage),
    }
  )
);
