export interface CartProduct {
  id: string;
  title: string;
  description: string;
  priceInCents: number;
  currency?: string;
  inventoryCount: number;
  imageUrl: string;
}

export interface CartItem {
  product: CartProduct;
  quantity: number;
}
