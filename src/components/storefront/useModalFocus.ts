"use client";

import { useEffect, type RefObject } from "react";

const eligible = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex="0"]';

export function useModalFocus(container: RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  useEffect(() => {
    const modal = container.current;
    if (!open || !modal) return;
    const previous = document.activeElement;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const siblings = Array.from(document.querySelectorAll<HTMLElement>(".shop-nav-wrap, #storefront-content, .shop-footer"))
      .filter(node => !node.contains(modal)).map(node => [node, node.inert] as const);
    siblings.forEach(([node]) => { node.inert = true; });
    const controls = () => Array.from(modal.querySelectorAll<HTMLElement>(eligible)).filter(node => !!node.getClientRects().length);
    const frame = requestAnimationFrame(() => (controls()[0] ?? modal).focus());
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); close(); return; }
      if (event.key !== "Tab") return;
      const nodes = controls();
      const first = nodes[0] ?? modal;
      const last = nodes[nodes.length - 1] ?? modal;
      if (!modal.contains(document.activeElement) || (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKey);
      siblings.forEach(([node, wasInert]) => { node.inert = wasInert; });
      document.body.style.overflow = oldOverflow;
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, [close, container, open]);
}
