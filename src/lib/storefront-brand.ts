import { bundledPublicDemo } from "../../scripts/public-demo-config.cjs";
import { cache } from "react";
import { prisma } from "./prisma";
import { getPublicStore } from "./merchant-settings";
import { type StorefrontProfile, readStorefrontProfile } from "./storefront-profile";

export const defaultStorefront = cache(async (): Promise<StorefrontProfile> => {
  const shop = await getPublicStore();
  return {
    schema: 1, name: shop.name, tagline: shop.demo ? "Good things for everyday." : shop.headline,
    description: shop.description, footer: "Objects for the days you make.", colors: {
      ink: "#222423", paper: "#f7f5f2", accent: "#f7a4d4", feature: "#5c8afd",
    }, typography: "dm-sans", logo: null, favicon: null, socialImage: null, hero: [],
    collection: { title: "Objects in focus.", description: "A closer look at the collection.", category: "" },
    story: { title: "Made for daily life.", body: "Discover useful objects for your home, desk and days in motion.", image: null, link: "/#catalog" },
    announcement: shop.announcement, marquee: "Good things for everyday",
    navigation: [], social: [], supportEmail: shop.supportEmail, contact: shop.contact, address: shop.businessAddress,
    policies: { shipping: shop.shippingPolicy, returns: shop.returnPolicy, privacy: "", terms: "" },
    seo: { title: "", description: "" }, motion: { hero: true, horizontal: true, marquee: true, accents: true, pointer: true },
  };
});

export const publishedStorefront = cache(async () => {
  if (bundledPublicDemo()) return defaultStorefront();
  const state = await prisma.storefrontWorkspace.findUnique({ where: { id: "store" },
    select: { published: { select: { payload: true } } } });
  return readStorefrontProfile(state?.published?.payload) ?? defaultStorefront();
});

export const storefrontAssetUrl = (id: string, draft = false) => draft ? "/admin/settings/branding/assets/" + id : "/brand-assets/" + id;

export function storefrontStyle(profile: StorefrontProfile) {
  return {
    "--shop-ink": profile.colors.ink, "--shop-paper": profile.colors.paper, "--shop-accent": profile.colors.accent,
    "--shop-feature": profile.colors.feature, "--shop-font": profile.typography === "system" ? "system-ui, sans-serif" : '"DM Sans Variable", sans-serif',
  } as React.CSSProperties;
}
