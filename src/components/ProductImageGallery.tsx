"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { ChevronLeft, ChevronRight, Maximize2, X } from "lucide-react";
import { catalogGallery, catalogPlaceholder } from "@/lib/catalog-images";
import { useModalFocus } from "@/components/storefront/useModalFocus";

export function ProductImageGallery({ mainImage, galleryUrls, title, pointer = true }: {
  mainImage: string; galleryUrls?: string | null; title: string; pointer?: boolean;
}) {
  const images = catalogGallery(mainImage, galleryUrls);
  const [index, setIndex] = useState(0);
  const [previous, setPrevious] = useState<string | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState(false);
  const [detailed, setDetailed] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  const frame = useRef(0);
  const pending = useRef<{ target: HTMLElement; x: number; y: number } | null>(null);
  useEffect(() => () => { if (frame.current) cancelAnimationFrame(frame.current); }, []);
  const close = useCallback(() => { setOpen(false); setZoom(false); }, []);
  useModalFocus(dialog, open, close);
  const image = failed.includes(images[index]) ? catalogPlaceholder : images[index];
  const available = image !== catalogPlaceholder;

  function aim(event: React.PointerEvent<HTMLElement>) {
    if (!pointer || event.pointerType !== "mouse" || !matchMedia("(hover: hover) and (pointer: fine)").matches ||
        matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "reduced") return;
    pending.current = { target: event.currentTarget, x: event.clientX, y: event.clientY };
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      if (!pending.current) return;
      const { target, x, y } = pending.current;
      const box = target.getBoundingClientRect();
      if (!box.width || !box.height) return;
      target.style.setProperty("--zoom-x", Math.max(0, Math.min(100, (x - box.left) / box.width * 100)) + "%");
      target.style.setProperty("--zoom-y", Math.max(0, Math.min(100, (y - box.top) / box.height * 100)) + "%");
    });
  }
  function resetAim(event: React.PointerEvent<HTMLElement>) {
    if (frame.current) cancelAnimationFrame(frame.current);
    frame.current = 0;
    pending.current = null;
    event.currentTarget.style.removeProperty("--zoom-x");
    event.currentTarget.style.removeProperty("--zoom-y");
  }
  function select(next: number) {
    const nextIndex = (next + images.length) % images.length;
    if (nextIndex === index) return;
    setPrevious(image);
    setIndex(nextIndex);
    setDetailed(false);
    setZoom(false);
  }
  function failedImage() { setFailed(previous => [...previous, images[index]]); }
  return <div className="space-y-4">
    <button type="button" className="shop-gallery-main" data-detailed={detailed && available && pointer}
      onPointerMove={aim} onPointerLeave={resetAim} disabled={!available}
      aria-label={available ? "Enlarge image of " + title : "Photo unavailable"}
      onClick={() => { setOpen(true); setZoom(false); }}>
      {previous && <Image src={previous} alt="" fill sizes="100vw" className="shop-gallery-previous" />}
      <Image key={image} src={image} alt={available ? title : ""} fill priority={index === 0}
        sizes="100vw" onError={failedImage}
        onAnimationEnd={() => setPrevious(null)}
        onLoad={event => {
          const img = event.currentTarget;
          // Decode the selected resource without srcset density correction.
          const resource = new window.Image();
          resource.onload = () => { if (img.isConnected) setDetailed(resource.naturalWidth >= img.clientWidth * 1.7); };
          resource.src = img.currentSrc;
        }} className="shop-gallery-photo" />
      {available ? <span className="shop-gallery-enlarge"><Maximize2 size={19} aria-hidden="true" /></span> :
        <span className="shop-gallery-unavailable">Photo unavailable</span>}
    </button>
    {images.length > 1 && <div className="flex flex-wrap items-center gap-3" aria-label="Product images">
      {images.map((img, idx) => <button key={img} type="button" onClick={() => select(idx)}
        aria-label={`View image ${idx + 1}`} aria-pressed={index === idx}
        className={`relative h-20 w-20 rounded-2xl overflow-hidden border-2 ${index === idx ? "border-indigo-600" : "border-slate-200"}`}>
        <Image src={img} alt="" fill sizes="80px" className="object-cover" />
      </button>)}
    </div>}
    {open && createPortal(<div className="shop-image-overlay" onClick={close}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-label={"Image viewer for " + title} tabIndex={-1}
        className="shop-image-viewer" onClick={event => event.stopPropagation()}
        onKeyDown={event => {
          if (event.key === "ArrowRight") { event.preventDefault(); select(index + 1); }
          if (event.key === "ArrowLeft") { event.preventDefault(); select(index - 1); }
        }}>
        <div className="shop-viewer-bar"><span>{title} · {index + 1} / {images.length}</span>
          <button type="button" onClick={close} aria-label="Close image viewer"><X size={22} /></button></div>
        <div className="shop-viewer-image" data-zoom={zoom} onPointerMove={aim} onPointerLeave={resetAim}>
          <Image key={image} src={image} alt={title} fill sizes="95vw" className="shop-viewer-photo" onError={failedImage} />
        </div>
        <div className="shop-viewer-bar">
          {images.length > 1 && <><button type="button" aria-label="Previous image" onClick={() => select(index - 1)}><ChevronLeft /></button>
            <button type="button" aria-label="Next image" onClick={() => select(index + 1)}><ChevronRight /></button></>}
          <button type="button" aria-pressed={zoom} onClick={() => setZoom(!zoom)}>{zoom ? "Zoom out" : "Zoom in"}</button>
        </div>
      </div>
    </div>, document.body)}
  </div>;
}
