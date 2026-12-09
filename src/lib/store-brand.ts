export const storeBrand = {
  name: process.env.NEXT_PUBLIC_SHOP_NAME?.trim() || "SHOP",
  headline: process.env.NEXT_PUBLIC_SHOP_HEADLINE?.trim() || "Good design for the everyday.",
  description: "Clothing, home goods, and useful objects for wherever the day takes you.",
  supportEmail: process.env.NEXT_PUBLIC_SHOP_SUPPORT_EMAIL?.trim() || "",
  demo: process.env.NEXT_PUBLIC_SHOP_DEMO === "1",
};
