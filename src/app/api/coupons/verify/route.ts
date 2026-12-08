import { NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rateLimit";
import { prisma } from "@/lib/prisma";
import { z } from "zod";

const CouponVerifySchema = z.object({
  code: z.string().min(1, "Coupon code is required"),
  subtotalInCents: z.number().int().positive("Subtotal must be positive"),
});

export async function POST(request: Request) {
  try {
    // Rate limit: 20 coupon verifications per minute per IP
    const clientIp = request.headers.get("x-forwarded-for")?.split(",")[0] || "unknown";
    const rateCheck = checkRateLimit(`coupon_verify_${clientIp}`, { limit: 20, windowMs: 60 * 1000 });
    if (!rateCheck.success) {
      return NextResponse.json(
        { error: "Too many requests. Please wait and try again." },
        { status: 429 }
      );
    }

    const body = await request.json();
    const parsed = CouponVerifySchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0].message },
        { status: 400 }
      );
    }

    const { code, subtotalInCents } = parsed.data;

    const coupon = await prisma.coupon.findUnique({
      where: { code: code.toUpperCase().trim() },
    });

    if (!coupon || !coupon.isActive) {
      return NextResponse.json(
        { error: "Invalid or inactive promotional code." },
        { status: 404 }
      );
    }

    if (coupon.expiresAt && new Date() > coupon.expiresAt) {
      return NextResponse.json(
        { error: "This promotional code has expired." },
        { status: 400 }
      );
    }

    if (coupon.maxUses && coupon.currentUses >= coupon.maxUses) {
      return NextResponse.json(
        { error: "This promotional code has reached its maximum usage limit." },
        { status: 400 }
      );
    }

    if (subtotalInCents < coupon.minOrderInCents) {
      const minDollars = (coupon.minOrderInCents / 100).toFixed(2);
      return NextResponse.json(
        { error: `This coupon requires a minimum subtotal of $${minDollars}.` },
        { status: 400 }
      );
    }

    // Calculate authoritative discount amount in integer cents
    let discountAmountInCents = 0;
    if (coupon.discountType === "PERCENTAGE") {
      discountAmountInCents = Math.round((subtotalInCents * coupon.discountValue) / 100);
    } else {
      discountAmountInCents = Math.min(coupon.discountValue, subtotalInCents);
    }

    return NextResponse.json({
      valid: true,
      couponId: coupon.id,
      code: coupon.code,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
      discountAmountInCents,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: "Failed to verify coupon code." },
      { status: 500 }
    );
  }
}
