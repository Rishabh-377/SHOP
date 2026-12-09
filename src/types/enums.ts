export type PaymentStatus = "PENDING" | "PAID" | "FAILED" | "REFUNDED";
export const PaymentStatus = {
  PENDING: "PENDING",
  PAID: "PAID",
  FAILED: "FAILED",
  REFUNDED: "REFUNDED",
} as const;

export type FulfillmentStatus =
  | "UNFULFILLED"
  | "PROCESSING"
  | "READY_TO_SHIP"
  | "SHIPPED"
  | "DELIVERED"
  | "CANCELLED";
export const FulfillmentStatus = {
  UNFULFILLED: "UNFULFILLED",
  PROCESSING: "PROCESSING",
  READY_TO_SHIP: "READY_TO_SHIP",
  SHIPPED: "SHIPPED",
  DELIVERED: "DELIVERED",
  CANCELLED: "CANCELLED",
} as const;

export type Role = "ADMIN" | "USER";
export const Role = {
  ADMIN: "ADMIN",
  USER: "USER",
} as const;
