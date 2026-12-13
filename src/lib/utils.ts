/**
 * Format integer price in cents to a standard currency string (e.g. 1999 -> $19.99)
 */
export function formatPrice(
  priceInCents: number,
  options: {
    currency?: "USD" | "EUR" | "GBP" | "INR";
    notation?: Intl.NumberFormatOptions["notation"];
  } = {}
) {
  const { currency = "USD", notation = "standard" } = options;

  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
    style: "currency",
    currency,
    notation,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(priceInCents / 100);
}
