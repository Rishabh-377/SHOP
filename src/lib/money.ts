export const currencies = ["usd", "inr"] as const;
export type Currency = typeof currencies[number];
export const maxMinor = 2_147_483_647;

export function currencyOf(value: unknown): Currency | undefined {
  return currencies.find(currency => currency === value);
}

export function checkedMinor(value: bigint | number) {
  if (typeof value === "number" && !Number.isSafeInteger(value)) throw new RangeError("Expected integer minor units.");
  if (value < 0 || value > maxMinor) throw new RangeError("Amount exceeds the supported range.");
  return Number(value);
}

export function roundedRatio(numerator: bigint, denominator: bigint) {
  if (numerator < 0n || denominator < 1n) throw new RangeError("Invalid rounding ratio.");
  return (numerator + denominator / 2n) / denominator;
}

export function allocateMinor(amount: number, weights: readonly number[]) {
  const target = BigInt(checkedMinor(amount));
  const total = weights.reduce((sum, weight) => sum + BigInt(checkedMinor(weight)), 0n);
  if (target === 0n) return weights.map(() => 0);
  if (total === 0n || target > total) throw new RangeError("Invalid allocation.");
  const parts = weights.map((weight, index) => {
    const product = target * BigInt(weight);
    return { index, amount: product / total, remainder: product % total };
  });
  let left = target - parts.reduce((sum, part) => sum + part.amount, 0n);
  for (const part of [...parts].sort((a, b) => a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1)) {
    if (!left) break;
    part.amount++;
    left--;
  }
  return parts.map(part => Number(part.amount));
}

export function formatMoney(minor: number, currency: string | null) {
  const supported = currencyOf(currency);
  if (!supported) return `${minor} minor units (currency unverified)`;
  return new Intl.NumberFormat(supported === "inr" ? "en-IN" : "en-US", {
    style: "currency", currency: supported.toUpperCase(),
  }).format(minor / 100);
}
