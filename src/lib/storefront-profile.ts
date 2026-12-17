import { z } from "zod";

const text = (max: number) => z.string().trim().max(max).refine(value => !/[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value));
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
export const storefrontAssetId = z.string().regex(/^[a-f0-9]{64}$/);
const artwork = z.object({ id: storefrontAssetId, alt: text(140).min(1) }).strict();
const localRoutes = new Set(["/", "/#catalog", "/?collection=featured#catalog", "/contact", "/faq", "/wishlist",
  "/account", "/policies/shipping", "/policies/returns", "/policies/privacy", "/policies/terms"]);
const internal = z.string().refine(value => localRoutes.has(value) || /^\/\?category=[a-z0-9-]{1,80}#catalog$/.test(value), "Use an approved storefront destination.");
const socialDomains = new Set(["instagram.com", "www.instagram.com", "facebook.com", "www.facebook.com", "linkedin.com",
  "www.linkedin.com", "youtube.com", "www.youtube.com", "pinterest.com", "www.pinterest.com"]);
const social = z.url().max(300).refine(value => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === "https:" && socialDomains.has(url.hostname) && !url.username && !url.password && !url.port &&
    /^\/[A-Za-z0-9_/@.-]+\/?$/.test(url.pathname) && !url.search && !url.hash;
}, "Use an approved HTTPS social profile.");

function luminance(value: string) {
  const rgb = [1, 3, 5].map(offset => Number.parseInt(value.slice(offset, offset + 2), 16) / 255)
    .map(channel => channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4);
  return rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
}
export function contrast(a: string, b: string) {
  const one = luminance(a);
  const two = luminance(b);
  return (Math.max(one, two) + .05) / (Math.min(one, two) + .05);
}
export const storefrontProfileSchema = z.object({
  schema: z.literal(1),
  name: text(70).min(2).regex(/^[^\r\n]+$/), tagline: text(125).min(2), description: text(450), footer: text(300),
  colors: z.object({ ink: color, paper: color, accent: color, feature: color }).strict(),
  typography: z.enum(["dm-sans", "system"]),
  logo: artwork.nullable(), favicon: storefrontAssetId.nullable(), socialImage: artwork.nullable(),
  hero: z.array(artwork).max(3),
  collection: z.object({ title: text(70).min(2), description: text(240), category: z.string().regex(/^[a-z0-9-]{0,80}$/) }).strict(),
  story: z.object({ title: text(80), body: text(1000), image: artwork.nullable(), link: internal }).strict(),
  announcement: text(180), marquee: text(100),
  navigation: z.array(z.object({ label: text(24).min(1), href: internal }).strict()).max(5),
  social: z.array(z.object({ label: text(25).min(1), href: social }).strict()).max(5),
  supportEmail: z.union([z.literal(""), z.email().max(200).regex(/^[a-z0-9._+-]+@[a-z0-9.-]+$/i)]),
  contact: text(400), address: text(450),
  policies: z.object({ shipping: text(4000), returns: text(4000), privacy: text(4000), terms: text(4000) }).strict(),
  seo: z.object({ title: text(100), description: text(180) }).strict(),
  motion: z.object({ hero: z.boolean(), horizontal: z.boolean(), marquee: z.boolean(), accents: z.boolean(), pointer: z.boolean().optional() }).strict()
    .transform(motion => ({ ...motion, pointer: motion.pointer ?? motion.accents })),
}).strict().superRefine(({ colors }, context) => {
  if (contrast(colors.ink, "#ffffff") < 4.5 || contrast(colors.ink, "#e8e2d9") < 4.5) {
    context.addIssue({ code: "custom", path: ["colors", "ink"], message: "Ink must remain legible on neutral cards and controls." });
  }
  if (contrast("#222423", colors.paper) < 4.5) {
    context.addIssue({ code: "custom", path: ["colors", "paper"], message: "The paper must keep dark transactional text legible." });
  }
  for (const surface of ["paper", "accent", "feature"] as const) {
    if (contrast(colors.ink, colors[surface]) < 4.5) context.addIssue({ code: "custom", path: ["colors", surface],
      message: "The foreground and surface must reach 4.5:1 contrast." });
  }
});
export type StorefrontProfile = z.infer<typeof storefrontProfileSchema>;

export function storefrontAssetIds(profile: StorefrontProfile) {
  return [...new Set([profile.logo?.id, profile.favicon, profile.socialImage?.id, profile.story.image?.id,
    ...profile.hero.map(image => image.id)].filter((id): id is string => Boolean(id)))];
}
export function readStorefrontProfile(value?: string | null) {
  if (!value) return null;
  try { return storefrontProfileSchema.safeParse(JSON.parse(value)).data ?? null; }
  catch { return null; }
}
