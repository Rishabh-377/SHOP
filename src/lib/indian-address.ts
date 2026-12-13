import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import { z } from "zod";
import { isIndianState, pinPattern } from "./indian-jurisdictions";

const addressText = (min: number, max: number) => z.string().trim().min(min).max(max)
  .refine(value => !/[\u0000-\u001f\u007f]/.test(value), "Remove control characters.");
export const indianState = z.custom<import("./indian-jurisdictions").IndianState>(
  value => typeof value === "string" && isIndianState(value), "Select an Indian state or union territory.",
);
export const indianPin = z.string().trim().regex(pinPattern, "Enter a six-digit Indian PIN.");
export const indianMobile = z.string().trim().max(32).transform((value, context) => {
  const phone = parsePhoneNumberFromString(value, { defaultCountry: "IN", extract: false });
  if (!phone || phone.country !== "IN" || phone.ext || !phone.isValid() || phone.getType() !== "MOBILE") {
    context.addIssue({ code: "custom", message: "Enter a valid Indian mobile number." });
    return z.NEVER;
  }
  return phone.number;
});

export const indianDestination = z.object({ country: z.literal("IN"), state: indianState, postalCode: indianPin });
export const indianAddress = indianDestination.extend({
  name: addressText(1, 100), phone: indianMobile, street: addressText(3, 200),
  locality: addressText(1, 100), landmark: addressText(0, 100).default(""), city: addressText(1, 80),
});
