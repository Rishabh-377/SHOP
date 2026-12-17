"use client";

import { useEffect, useRef, type RefObject } from "react";
import { usePathname } from "next/navigation";

const eligible = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex="0"]';
export const overlayEvent = "shop-overlay-change";
let locks = 0;
let releaseDocument: (() => void) | undefined;

function lockDocument() {
  if (locks++ === 0) {
    const html = document.documentElement;
    const body = document.body;
    const x = window.scrollX;
    const y = window.scrollY;
    const path = location.pathname;
    const oldHtml = html.style.overflow;
    const oldBody = body.style.overflow;
    const siblings = Array.from(document.querySelectorAll<HTMLElement>(".shop-nav-wrap, #storefront-content, .shop-footer, .shop-announcement, .shop-skip"))
      .map(node => [node, node.inert] as const);
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    html.dataset.overlay = "open";
    siblings.forEach(([node]) => { node.inert = true; });
    window.dispatchEvent(new Event(overlayEvent));
    releaseDocument = () => {
      siblings.forEach(([node, wasInert]) => { node.inert = wasInert; });
      html.style.overflow = oldHtml;
      body.style.overflow = oldBody;
      delete html.dataset.overlay;
      window.dispatchEvent(new Event(overlayEvent));
      if (location.pathname === path && (window.scrollX !== x || window.scrollY !== y))
        window.scrollTo({ left: x, top: y, behavior: "instant" });
    };
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--locks === 0) {
      releaseDocument?.();
      releaseDocument = undefined;
    }
  };
}

export function useModalFocus(container: RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  const path = usePathname();
  const lastPath = useRef(path);
  const closeRef = useRef(close);
  useEffect(() => { closeRef.current = close; }, [close]);
  useEffect(() => {
    if (lastPath.current !== path && open) closeRef.current();
    lastPath.current = path;
  }, [path, open]);
  useEffect(() => {
    const modal = container.current;
    if (!open || !modal) return;
    const previous = document.activeElement;
    const path = location.pathname;
    const unlock = lockDocument();
    const controls = () => Array.from(modal.querySelectorAll<HTMLElement>(eligible))
      .filter(node => !!node.getClientRects().length && !node.closest("[inert]"));
    (controls()[0] ?? modal).focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); closeRef.current(); return; }
      if (event.key !== "Tab") return;
      const nodes = controls();
      const first = nodes[0] ?? modal;
      const last = nodes[nodes.length - 1] ?? modal;
      if (!modal.contains(document.activeElement) || (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus({ preventScroll: true });
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      unlock();
      if (location.pathname === path && previous instanceof HTMLElement && previous.isConnected)
        previous.focus({ preventScroll: true });
    };
  }, [container, open]);
}
