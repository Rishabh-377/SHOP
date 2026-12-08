import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  console.log("🌱 Starting commercial V2 database seed...");

  // 1. Seed Categories
  const categories = [
    {
      name: "Desk & Workspace",
      slug: "desk-workspace",
      description: "Precision-engineered accessories and ergonomics for high-output environments.",
    },
    {
      name: "Audio & Acoustics",
      slug: "audio-acoustics",
      description: "Studio-grade sound reproduction and wireless acoustic equipment.",
    },
    {
      name: "Leather Goods",
      slug: "leather-goods",
      description: "Handcrafted vegetable-tanned full-grain leather carry items.",
    },
    {
      name: "Kitchen & Brew",
      slug: "kitchen-brew",
      description: "Artisanal coffee and pour-over essentials designed for daily ritual.",
    },
    {
      name: "Apparel & Carry",
      slug: "apparel-carry",
      description: "Heavyweight organic textiles and tailored everyday minimalist silhouettes.",
    },
  ];

  const categoryMap = new Map<string, string>();
  for (const cat of categories) {
    const record = await prisma.category.upsert({
      where: { slug: cat.slug },
      update: cat,
      create: cat,
    });
    categoryMap.set(cat.slug, record.id);
  }
  console.log(`✅ Seeded ${categories.length} product categories.`);

  // 2. Seed Admin and Customer Users
  const adminPasswordHash = await bcrypt.hash("AdminPassword2026!Secure", 12);
  const customerPasswordHash = await bcrypt.hash("CustomerPassword2026!Secure", 12);

  const adminUser = await prisma.user.upsert({
    where: { email: "admin@shop.internal" },
    update: {
      name: "Chief Merchant Admin",
      passwordHash: adminPasswordHash,
      role: "ADMIN",
    },
    create: {
      email: "admin@shop.internal",
      name: "Chief Merchant Admin",
      passwordHash: adminPasswordHash,
      role: "ADMIN",
    },
  });

  const demoCustomer = await prisma.user.upsert({
    where: { email: "alex.mercer@example.com" },
    update: {
      name: "Alex Mercer",
      passwordHash: customerPasswordHash,
      role: "CUSTOMER",
    },
    create: {
      email: "alex.mercer@example.com",
      name: "Alex Mercer",
      phone: "+1 (415) 890-1234",
      passwordHash: customerPasswordHash,
      role: "CUSTOMER",
    },
  });

  // Seed Default Customer Address
  await prisma.address.deleteMany({ where: { userId: demoCustomer.id } });
  await prisma.address.create({
    data: {
      userId: demoCustomer.id,
      name: "Alex Mercer",
      street: "580 Howard Street, Suite 400",
      city: "San Francisco",
      state: "CA",
      postalCode: "94105",
      country: "US",
      isDefault: true,
    },
  });

  console.log(`✅ Seeded users: Admin (${adminUser.email}) and Customer (${demoCustomer.email}).`);

  // 3. Seed Products with Categories, Compare Pricing, and Gallery Images
  const sampleProducts = [
    {
      title: "Minimalist Matte Black Desk Lamp",
      slug: "minimalist-matte-black-desk-lamp",
      description: "Architectural precision lighting with dual-axis articulation, dimmable warm-to-cool LED temperature control, and a weighted anodized aluminum base.",
      priceInCents: 8900,
      compareAtCents: 11900, // $119 MSRP
      inventoryCount: 24,
      isActive: true,
      isFeatured: true,
      sku: "DSK-LMP-BLK",
      categoryId: categoryMap.get("desk-workspace"),
      imageUrl: "https://images.unsplash.com/photo-1507473885765-e6ed057f782c?w=800&auto=format&fit=crop&q=80",
      galleryUrls: JSON.stringify([
        "https://images.unsplash.com/photo-1507473885765-e6ed057f782c?w=800&auto=format&fit=crop&q=80",
        "https://images.unsplash.com/photo-1534349762230-e0cadf78f5da?w=800&auto=format&fit=crop&q=80",
      ]),
      specifications: JSON.stringify({
        "Material": "Anodized Aerospace-Grade Aluminum",
        "Color Temperature": "2700K - 6500K Tunable",
        "Brightness": "950 Lumens (CRI > 95)",
        "Power Source": "USB-C 20W Power Delivery",
        "Weight": "1.4 kg / 3.1 lbs",
      }),
    },
    {
      title: "Wireless Mechanical Keyboard",
      slug: "wireless-mechanical-keyboard",
      description: "Compact 75% layout mechanical keyboard featuring hot-swappable tactile switches, factory-lubed stabilizers, PBT dye-sub keycaps, and tri-mode connectivity.",
      priceInCents: 14500,
      compareAtCents: 18000,
      inventoryCount: 15,
      isActive: true,
      isFeatured: true,
      sku: "KB-75-WRL",
      categoryId: categoryMap.get("desk-workspace"),
      imageUrl: "https://images.unsplash.com/photo-1587829741301-dc798b83add3?w=800&auto=format&fit=crop&q=80",
      galleryUrls: JSON.stringify([
        "https://images.unsplash.com/photo-1587829741301-dc798b83add3?w=800&auto=format&fit=crop&q=80",
        "https://images.unsplash.com/photo-1618384887929-16ec33fab9ef?w=800&auto=format&fit=crop&q=80",
      ]),
      specifications: JSON.stringify({
        "Layout": "75% ANSI (84 Keys)",
        "Switch Type": "Gateron Baby Kangaroo Tactile",
        "Connectivity": "Bluetooth 5.2 / 2.4GHz / USB-C",
        "Battery Life": "Up to 240 Hours (Backlight Off)",
        "Keycaps": "1.5mm PBT Dye-Sublimated",
      }),
    },
    {
      title: "Noise-Cancelling Studio Headphones",
      slug: "noise-cancelling-studio-headphones",
      description: "Custom-tuned 45mm dynamic drivers delivering reference-grade spatial acoustics, active adaptive hybrid noise cancellation, and 40-hour ultra-long battery life.",
      priceInCents: 24900,
      compareAtCents: 29900,
      inventoryCount: 12,
      isActive: true,
      isFeatured: true,
      sku: "AUD-HD-PRO",
      categoryId: categoryMap.get("audio-acoustics"),
      imageUrl: "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=800&auto=format&fit=crop&q=80",
      galleryUrls: JSON.stringify([
        "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=800&auto=format&fit=crop&q=80",
        "https://images.unsplash.com/photo-1484704849700-f032a568e944?w=800&auto=format&fit=crop&q=80",
      ]),
      specifications: JSON.stringify({
        "Driver": "45mm Custom Bio-Cellulose",
        "Frequency Response": "10Hz - 40,000Hz",
        "Noise Cancellation": "Hybrid Active (4 Mics)",
        "Battery": "40 Hours Playback",
        "Codecs": "LDAC, AAC, SBC, aptX HD",
      }),
    },
    {
      title: "Full-Grain Italian Leather Cardholder",
      slug: "full-grain-italian-leather-cardholder",
      description: "Handcrafted vegetable-tanned Italian leather with RFID-blocking aluminum inner core, hand-stitched waxed thread, and capacity for 6 cards and folded banknotes.",
      priceInCents: 4500,
      compareAtCents: 6000,
      inventoryCount: 30,
      isActive: true,
      isFeatured: false,
      sku: "LTH-WLT-TAN",
      categoryId: categoryMap.get("leather-goods"),
      imageUrl: "https://images.unsplash.com/photo-1627123424574-724758594e93?w=800&auto=format&fit=crop&q=80",
      galleryUrls: JSON.stringify([
        "https://images.unsplash.com/photo-1627123424574-724758594e93?w=800&auto=format&fit=crop&q=80",
      ]),
      specifications: JSON.stringify({
        "Leather": "Full-Grain Vegetable Tanned (Pisa, Italy)",
        "Capacity": "6-8 Cards + Cash Pocket",
        "Security": "Integrated RFID Protection",
        "Dimensions": "102mm x 70mm x 8mm",
      }),
    },
    {
      title: "Precision Ceramic Pour-Over Kettle",
      slug: "precision-ceramic-pour-over-kettle",
      description: "1.0L capacity gooseneck electric kettle featuring integrated digital temperature readout, hold warm function, and ergonomic counterbalanced walnut handle.",
      priceInCents: 9800,
      compareAtCents: 12500,
      inventoryCount: 18,
      isActive: true,
      isFeatured: false,
      sku: "KTN-KTL-01",
      categoryId: categoryMap.get("kitchen-brew"),
      imageUrl: "https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?w=800&auto=format&fit=crop&q=80",
      galleryUrls: JSON.stringify([
        "https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?w=800&auto=format&fit=crop&q=80",
      ]),
      specifications: JSON.stringify({
        "Capacity": "1.0 Liter",
        "Power": "1200W Rapid Boiling Base",
        "Temperature Range": "104°F - 212°F Precision PID",
        "Materials": "304 Stainless Steel & American Walnut",
      }),
    },
    {
      title: "Heavyweight Organic Cotton Hoodie",
      slug: "heavyweight-organic-cotton-hoodie",
      description: "500 GSM French terry custom-milled organic cotton with double-needle reverse coverstitch, unbrushed interior loop, and tailored relaxed drop-shoulder silhouette.",
      priceInCents: 11000,
      compareAtCents: 14000,
      inventoryCount: 20,
      isActive: true,
      isFeatured: false,
      sku: "APP-HD-CHRC",
      categoryId: categoryMap.get("apparel-carry"),
      imageUrl: "https://images.unsplash.com/photo-1556905055-8f358a7a47b2?w=800&auto=format&fit=crop&q=80",
      galleryUrls: JSON.stringify([
        "https://images.unsplash.com/photo-1556905055-8f358a7a47b2?w=800&auto=format&fit=crop&q=80",
      ]),
      specifications: JSON.stringify({
        "Fabric Weight": "500 GSM Heavy French Terry",
        "Composition": "100% GOTS-Certified Organic Cotton",
        "Fit": "Tailored Relaxed Drop-Shoulder",
        "Care": "Machine Wash Cold, Hang Dry",
      }),
    },
  ];

  for (const product of sampleProducts) {
    const createdProduct = await prisma.product.upsert({
      where: { slug: product.slug },
      update: product,
      create: product,
    });

    // Seed Verified Reviews
    await prisma.review.deleteMany({ where: { productId: createdProduct.id } });
    await prisma.review.createMany({
      data: [
        {
          productId: createdProduct.id,
          userId: demoCustomer.id,
          authorName: "Marcus Vance",
          authorEmail: "marcus.v@example.com",
          rating: 5,
          title: "Exceptional build quality and finish",
          content: "Far exceeded expectations. The machining tolerance and materials feel like a product twice the price point. Packaging was also flawless.",
          isVerified: true,
          isApproved: true,
        },
        {
          productId: createdProduct.id,
          authorName: "Elena Rostova",
          authorEmail: "elena.r@example.com",
          rating: 5,
          title: "Daily driver, seamless experience",
          content: "I have used this daily for three weeks. Flawless ergonomics and minimalist aesthetics. Highly recommended.",
          isVerified: true,
          isApproved: true,
        },
      ],
    });
  }
  console.log(`✅ Seeded ${sampleProducts.length} commercial products with reviews and specs.`);

  // 4. Seed Active Promotional Coupons
  const coupons = [
    {
      code: "WELCOME10",
      discountType: "PERCENTAGE",
      discountValue: 10, // 10% off
      minOrderInCents: 5000, // $50 min order
      isActive: true,
    },
    {
      code: "SAVE25",
      discountType: "FIXED",
      discountValue: 2500, // $25.00 off
      minOrderInCents: 10000, // $100 min order
      isActive: true,
    },
    {
      code: "SPECIAL20",
      discountType: "PERCENTAGE",
      discountValue: 20, // 20% off
      minOrderInCents: 0,
      isActive: true,
    },
  ];

  for (const coupon of coupons) {
    await prisma.coupon.upsert({
      where: { code: coupon.code },
      update: coupon,
      create: coupon,
    });
  }
  console.log(`✅ Seeded ${coupons.length} promotional coupons (WELCOME10, SAVE25, SPECIAL20).`);
}

main()
  .catch((e) => {
    console.error("❌ Seeding failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
