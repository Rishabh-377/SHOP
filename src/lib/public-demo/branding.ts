import type { StorefrontProfile } from "../storefront-profile";
import type { DemoSession } from "./session";
export function demoProfile(profile: StorefrontProfile, brand?: DemoSession["brand"]): StorefrontProfile {
  if (!brand) return profile;
  const colors = brand.palette === "sage" ? { ink: "#222423", paper: "#f0f5ed", accent: "#b5d6ad", feature: "#b5c9ef" } :
    brand.palette === "sand" ? { ink: "#222423", paper: "#faf0df", accent: "#f4bc92", feature: "#c6c3ef" } : profile.colors;
  return { ...profile, name: brand.name, tagline: brand.tagline, colors };
}
