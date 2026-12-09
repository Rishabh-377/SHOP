import { z } from "zod";

export const CartItemSchema = z.object({
  productId: z.string().min(1, "Product ID is required"),
  quantity: z
    .number()
    .int("Quantity must be an integer")
    .min(1, "Quantity must be at least 1")
    .max(99, "Maximum quantity per item is 99"),
});

export const VerifyCartRequestSchema = z.object({
  items: z
    .array(CartItemSchema)
    .min(1, "At least one item is required in the cart"),
});

export const ShippingInfoSchema = z.object({
  name: z.string().min(2, "Full name must be at least 2 characters").max(100),
  address: z.string().min(5, "Street address must be at least 5 characters").max(200),
  city: z.string().min(2, "City must be at least 2 characters").max(100),
  state: z.string().min(2, "State must be at least 2 characters").max(50),
  postalCode: z.string().min(3, "ZIP/Postal code must be at least 3 characters").max(20),
});

export const CheckoutRequestSchema = z.object({
  items: z.array(CartItemSchema).min(1, "Cart cannot be empty"),
  customerEmail: z.string().email("Please provide a valid email address").optional(),
  shippingInfo: ShippingInfoSchema.optional(),
});

const productPrice = z.union([z.string().trim(), z.number().transform(String)])
  .pipe(z.string().regex(/^\d{1,6}(?:\.\d{1,2})?$/, "Enter a price in dollars with at most two decimal places"))
  .transform((value) => {
    const [dollars, cents = ""] = value.split(".");
    return Number(dollars) * 100 + Number(cents.padEnd(2, "0"));
  })
  .refine((cents) => cents > 0, "Price must be greater than 0");

export const CreateProductSchema = z.object({
  title: z.string().min(2, "Title must be at least 2 characters").max(150),
  description: z.string().min(10, "Description must be at least 10 characters"),
  price: productPrice,
  inventoryCount: z.coerce.number().int().min(0, "Inventory cannot be negative").max(2147483647),
  imageUrl: z.string().max(2048).refine((value) => {
    if (/^\/demo\/[a-z-]+\.webp$/.test(value)) return true;
    try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password; }
    catch { return false; }
  }, "Use an HTTPS image URL or a local demo image"),
  slug: z.string().optional(),
});

export const UpdateProductSchema = CreateProductSchema.extend({
  id: z.string().min(1, "Product ID is required"),
  isActive: z.boolean().optional(),
});

export const AdminLoginSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(1).refine((value) => new TextEncoder().encode(value).length <= 72),
});
