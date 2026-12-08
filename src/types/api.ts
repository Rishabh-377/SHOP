export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}

export interface VerifyCartItemRequest {
  productId: string;
  quantity: number;
}

export interface VerifyCartRequest {
  items: VerifyCartItemRequest[];
}

export interface ValidatedCartItem {
  productId: string;
  title: string;
  priceInCents: number;
  imageUrl: string;
  quantity: number;
  lineTotalInCents: number;
  inventoryCount: number;
}

export interface VerifyCartResponse {
  items: ValidatedCartItem[];
  calculatedTotal: number;
  itemCount: number;
}
