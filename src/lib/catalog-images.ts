export const catalogPlaceholder = "/demo/image-unavailable.webp";

const misleadingLegacyImages = new Set([
  "toys", "precision-ceramic-pour-over-kettle", "heavyweight-organic-cotton-hoodie",
]);

export function catalogImage(slug: string, image: string) {
  return misleadingLegacyImages.has(slug) && !image.startsWith("/") ? catalogPlaceholder : image;
}
