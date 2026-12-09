"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { updateAccountWishlist } from "@/app/actions/wishlist";
import { useWishlistStore } from "@/store/wishlistStore";
import type { CartProduct } from "@/types/cart";

type Wishlist = {
  items: CartProduct[];
  addItem: (item: CartProduct) => void;
  removeItem: (id: string) => void;
  clearWishlist: () => void;
  error: boolean;
  pending: boolean;
};

const context = createContext<Wishlist | null>(null);

function AccountWishlist({ customerId, children }: { customerId: string; children: React.ReactNode }) {
  const [items, setItems] = useState<CartProduct[]>([]);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState(false);
  const requests = useRef(Promise.resolve());

  function enqueue(input: Parameters<typeof updateAccountWishlist>[1], clearGuest = false) {
    setPending(true);
    requests.current = requests.current.catch(() => {}).then(async () => {
      try {
        const updated = await updateAccountWishlist(customerId, input);
        if (updated) {
          setItems(updated);
          if (clearGuest) useWishlistStore.getState().clearWishlist();
        }
        setError(updated === null);
      } catch {
        setError(true);
      } finally {
        setPending(false);
      }
    });
  }

  useEffect(() => {
    const sync = () => enqueue({ kind: "sync", ids: useWishlistStore.getState().items.map((item) => item.id).slice(0, 100) }, true);
    if (useWishlistStore.persist.hasHydrated()) sync();
    else return useWishlistStore.persist.onFinishHydration(sync);
    // The provider is remounted whenever the authenticated customer changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerId]);

  return <context.Provider value={{
    items, pending, error,
    addItem: (item) => enqueue({ kind: "add", id: item.id }),
    removeItem: (id) => enqueue({ kind: "remove", id }),
    clearWishlist: () => enqueue({ kind: "clear" }),
  }}>{children}</context.Provider>;
}

export function SavedWishlistProvider({ customerId, children }: { customerId?: string; children: React.ReactNode }) {
  return customerId ? <AccountWishlist key={customerId} customerId={customerId}>{children}</AccountWishlist> : children;
}

export function useSavedWishlist(): Wishlist {
  const guest = useWishlistStore();
  return useContext(context) ?? { ...guest, error: false, pending: false };
}
