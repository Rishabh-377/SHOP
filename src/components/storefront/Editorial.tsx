import Image from "next/image";
import Link from "next/link";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { type StorefrontProfile } from "@/lib/storefront-profile";
import { storefrontAssetUrl } from "@/lib/storefront-brand";
import { catalogImage, catalogPlaceholder } from "@/lib/catalog-images";
import { formatMoney } from "@/lib/money";
import { MotionMarquee } from "@/components/motion/MotionControls";
import { MotionScene } from "@/components/motion/MotionScene";

type EditorialProduct = { id: string; slug: string; title: string; imageUrl: string; priceInCents: number; currency: string };
const originalCards = [
  { src: "/demo/backpack.webp", alt: "Canvas backpack", caption: "Carry", type: "Goods for getting out" },
  { src: "/demo/headphones.webp", alt: "Wireless headphones", caption: "Listen", type: "Desk to daybreak" },
  { src: "/demo/vase.webp", alt: "Sculptural vase", caption: "Make room", type: "Objects for home" },
];

export function Editorial({ profile, products, demo = false, preview = false, reduced = false }: {
  profile: StorefrontProfile; products: EditorialProduct[]; demo?: boolean; preview?: boolean; reduced?: boolean;
}) {
  const distinctImages = new Set<string>();
  const gallery = products.flatMap(product => {
    const src = catalogImage(product.slug, product.imageUrl);
    if (src === catalogPlaceholder || distinctImages.has(src)) return [];
    distinctImages.add(src);
    return [{ ...product, src }];
  }).slice(0, 5);
  const cards = profile.hero.length ? profile.hero.map(item => ({
    src: storefrontAssetUrl(item.id, preview), alt: item.alt, caption: item.alt, type: "",
  })) : demo ? originalCards : gallery.slice(0, 3).map(item => ({
    src: item.src, alt: item.title, caption: item.title, type: "",
  }));
  const asset = profile.story.image && storefrontAssetUrl(profile.story.image.id, preview);
  const catalog = "#catalog";
  return <MotionScene reduced={reduced} className="shop-editorial">
    <section className="shop-hero" data-hero aria-labelledby="hero-heading">
      <div className="shop-hero-inner">
        <div className="shop-hero-detail">
          {demo && <p className="shop-kicker"><i aria-hidden="true" /> Everyday goods / {profile.name}</p>}
          <h1 id="hero-heading" data-hero-copy={profile.motion.hero ? "" : undefined}>{profile.tagline}</h1>
          {profile.description && <p className="shop-hero-description">{profile.description}</p>}
          <Link href={catalog} className="shop-cta">Explore the collection <ArrowDownRight size={19} aria-hidden="true" /></Link>
        </div>
        {cards.length > 0 && <div className="shop-composition" aria-label="Selected merchandise">
          {cards.map((item, index) => <figure key={item.src} data-hero-card={profile.motion.hero ? index : undefined}
            className={`shop-hero-card shop-hero-card-${index + 1}`}>
            <div data-assembly={profile.motion.hero ? "" : undefined} className="shop-polaroid">
              <div className="shop-polaroid-image"><Image src={item.src} alt={item.alt} fill sizes="(min-width: 1100px) 30vw, 52vw"
                unoptimized={item.src.startsWith("/admin/")} preload={index === 1} className="object-cover" /></div>
              <figcaption className="shop-polaroid-label"><span>{item.caption}</span>{item.type && <span>{item.type}</span>}</figcaption>
            </div>
          </figure>)}
          {profile.motion.accents && <div aria-hidden="true" className="shop-stamp"><span>✳</span></div>}
        </div>}
      </div>
      <div className="shop-hero-foot"><span>{profile.name}</span><span>Scroll to explore <ArrowDownRight size={14} aria-hidden="true" /></span></div>
    </section>
    {gallery.length > 0 && <section className="shop-stage" data-stage aria-labelledby="featured-heading">
      <div data-stage-wash={profile.motion.accents ? "" : undefined} className="shop-stage-wash" aria-hidden="true" />
      <header className="shop-stage-intro">
        <p className="shop-kicker"><i aria-hidden="true" /> Featured collection</p>
        <h2 id="featured-heading" data-reveal={profile.motion.accents ? "" : undefined}>{profile.collection.title}</h2>
        {profile.collection.description && <p>{profile.collection.description}</p>}
        <Link className="shop-text-link" href={catalog}>Skip to catalog <ArrowDownRight size={17} aria-hidden="true" /></Link>
      </header>
      <section className="shop-showcase" data-horizontal={profile.motion.horizontal ? "" : undefined} aria-label="Featured objects">
        <div className="shop-showcase-sticky">
          <div data-rail className="shop-showcase-rail">
            <div data-track className="shop-showcase-track">
              {gallery.map(item => <article key={item.id} className="shop-showcase-card">
                <Link href={preview ? catalog : "/products/" + item.slug} aria-label={"Featured product: " + item.title} className="shop-showcase-link">
                  <Image src={item.src} alt="" fill sizes="(min-width: 1024px) 33vw, 75vw" className="object-cover" />
                  <span className="shop-showcase-arrow"><ArrowUpRight size={20} aria-hidden="true" /></span>
                </Link>
                <div className="shop-showcase-caption"><h3>{item.title}</h3><p>{formatMoney(item.priceInCents, item.currency)}</p></div>
              </article>)}
            </div>
          </div>
          <div data-progress className="shop-showcase-progress" aria-hidden="true"><span /></div>
        </div>
      </section>
    </section>}
    {profile.marquee && <MotionMarquee enabled={profile.motion.marquee && !reduced}>{profile.marquee}</MotionMarquee>}
    {profile.story.title && <section className="shop-story">
      <div className="shop-story-copy"><h2 data-reveal={profile.motion.accents ? "" : undefined}>{profile.story.title}</h2><p>{profile.story.body}</p>
        <Link href={preview ? catalog : profile.story.link} className="shop-text-link">Browse products <ArrowUpRight size={17} aria-hidden="true" /></Link></div>
      {(asset || demo) && <div className="shop-story-media" data-reveal={profile.motion.accents ? "" : undefined}>
        <Image src={asset ?? "/demo/hero.webp"} alt={profile.story.image?.alt ?? "Everyday objects on sunlit limestone"}
          fill sizes="(min-width: 1024px) 48vw, 100vw" className="object-cover" unoptimized={preview} />
      </div>}
    </section>}
  </MotionScene>;
}
