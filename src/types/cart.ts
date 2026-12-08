export interface CartProduct {
  id: string;
  title: string;
  description: string;
  priceInCents: number;
  inventoryCount: number;
  imageUrl: string;
}

export interface CartItem {
  product: CartProduct;
  quantity: number;
}
