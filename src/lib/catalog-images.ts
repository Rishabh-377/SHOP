export const catalogPlaceholder = "/demo/image-unavailable.webp";

const misleadingLegacyImages = new Set([
  "toys", "precision-ceramic-pour-over-kettle", "heavyweight-organic-cotton-hoodie",
]);

export function isCatalogAssetPath(value: string) {
  return /^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(?:png|jpe?g|webp|avif)$/.test(value);
}

export function isTrustedCatalogImage(value: string) {
  if (isCatalogAssetPath(value)) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "images.unsplash.com" &&
      !url.port && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function catalogImage(slug: string, image: string) {
  if (!isTrustedCatalogImage(image) || (misleadingLegacyImages.has(slug) && !isCatalogAssetPath(image))) return catalogPlaceholder;
  return image;
}
