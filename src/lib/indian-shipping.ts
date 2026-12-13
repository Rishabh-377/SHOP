import { z } from "zod";
import { indianDestination, indianPin, indianState } from "./indian-address";
import { moneyField } from "./indian-tax";

const pinRange = z.tuple([indianPin, indianPin]).refine(([first, last]) => first <= last, "PIN range is reversed.");
const zone = z.object({
  name: z.string().trim().min(2).max(80),
  state: indianState,
  priority: z.number().int().min(1).max(1000),
  pins: z.array(indianPin).max(2000),
  ranges: z.array(pinRange).max(50),
  price: moneyField,
  freeAt: moneyField.nullable(),
  estimatedDays: z.tuple([z.number().int().min(1).max(90), z.number().int().min(1).max(90)]),
}).refine(entry => entry.pins.length || entry.ranges.length, "Each zone needs explicitly verified PIN coverage.")
  .refine(entry => entry.estimatedDays[0] <= entry.estimatedDays[1], "Delivery date range is reversed.");

export const indianShippingSettings = z.object({
  zones: z.array(zone).min(1).max(100),
  excludedPins: z.array(indianPin).max(2000),
  coverageReference: z.string().trim().min(4).max(300),
}).refine(settings => new Set(settings.zones.map(entry => entry.priority)).size === settings.zones.length,
  "Shipping zone priorities must be unique.");

type Destination = z.output<typeof indianDestination>;
type Settings = z.output<typeof indianShippingSettings>;
type ShippingQuote = { name: string; price: number; estimatedDays: [number, number] };
export type IndianShippingAdapter = (settings: Settings, destination: Destination, discountedSubtotal: number) => ShippingQuote | null;

export const merchantPinCoverage: IndianShippingAdapter = (settings, destination, discountedSubtotal) => {
  const { postalCode, state } = destination;
  if (settings.excludedPins.includes(postalCode)) return null;
  const match = settings.zones
    .filter(zone => zone.state === state && (zone.pins.includes(postalCode) ||
      zone.ranges.some(([first, last]) => first <= postalCode && postalCode <= last)))
    .sort((a, b) => a.priority - b.priority)[0];
  if (!match) return null;
  return { name: match.name, price: match.freeAt !== null && discountedSubtotal >= match.freeAt ? 0 : match.price,
    estimatedDays: match.estimatedDays };
};
