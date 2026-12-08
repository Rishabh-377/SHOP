import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { CartItem, CartProduct } from "@/types/cart";

interface CartState {
  items: CartItem[];
  isOpen: boolean;
  
  // Cart Actions
  addItem: (product: CartProduct, quantity?: number) => void;
  removeItem: (productId: string) => void;
  updateQuantity: (productId: string, quantity: number) => void;
  clearCart: () => void;
  
  // Drawer Actions
  openCart: () => void;
  closeCart: () => void;
  toggleCart: () => void;
  
  // Computed helpers
  getTotalItems: () => number;
  getSubtotalInCents: () => number;
}

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      items: [],
      isOpen: false,

      addItem: (product: CartProduct, quantity = 1) => {
        if (quantity <= 0) return;

        const currentItems = get().items;
        const existingIndex = currentItems.findIndex(
          (item) => item.product.id === product.id
        );

        if (existingIndex > -1) {
          const updatedItems = [...currentItems];
          const newQty = updatedItems[existingIndex].quantity + quantity;
          
          // Cap at inventoryCount if product has an inventory limit
          const maxAllowed = product.inventoryCount > 0 
            ? Math.min(newQty, product.inventoryCount) 
            : newQty;

          updatedItems[existingIndex] = {
            ...updatedItems[existingIndex],
            product, // Refresh latest product details
            quantity: maxAllowed,
          };

          set({ items: updatedItems, isOpen: true });
        } else {
          const initialQty = product.inventoryCount > 0
            ? Math.min(quantity, product.inventoryCount)
            : quantity;

          set({
            items: [...currentItems, { product, quantity: initialQty }],
            isOpen: true,
          });
        }
      },

      removeItem: (productId: string) => {
        set({
          items: get().items.filter((item) => item.product.id !== productId),
        });
      },

      updateQuantity: (productId: string, quantity: number) => {
        if (quantity <= 0) {
          get().removeItem(productId);
          return;
        }

        const updatedItems = get().items.map((item) => {
          if (item.product.id === productId) {
            const cappedQty = item.product.inventoryCount > 0
              ? Math.min(quantity, item.product.inventoryCount)
              : quantity;
            return { ...item, quantity: cappedQty };
          }
          return item;
        });

        set({ items: updatedItems });
      },

      clearCart: () => {
        set({ items: [] });
      },

      openCart: () => set({ isOpen: true }),
      closeCart: () => set({ isOpen: false }),
      toggleCart: () => set((state) => ({ isOpen: !state.isOpen })),

      getTotalItems: () => {
        return get().items.reduce((total, item) => total + item.quantity, 0);
      },

      getSubtotalInCents: () => {
        return get().items.reduce(
          (total, item) => total + item.product.priceInCents * item.quantity,
          0
        );
      },
    }),
    {
      name: "shop-cart-storage",
      storage: createJSONStorage(() => localStorage),
      // Only persist items array to localStorage, keep drawer open/close state ephemeral in session
      partialize: (state) => ({ items: state.items } as CartState),
    }
  )
);
