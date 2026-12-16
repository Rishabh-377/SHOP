"use client";

import { useEffect, useRef, type ReactNode } from "react";

const desktop = "(min-width: 1024px) and (min-height: 630px) and (pointer: fine)";
export const motionPreferenceEvent = "shop-motion-preference";

export function MotionScene({ children, className, reduced = false }: {
  children: ReactNode; className?: string; reduced?: boolean;
}) {
  const target = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = target.current;
    if (!element) return;
    const root: HTMLDivElement = element;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const wide = window.matchMedia(desktop);
    let cleanup = () => {};
    let revision = 0;

    function activate() {
      cleanup();
      const attempt = ++revision;
      if (reduced || preference.matches || document.documentElement.dataset.motion === "reduced") return;
      void Promise.all([import("gsap"), import("gsap/ScrollTrigger")]).then(([{ gsap }, { ScrollTrigger }]) => {
        if (attempt !== revision) return;
        gsap.registerPlugin(ScrollTrigger);
        const featured = root.querySelector<HTMLElement>("[data-horizontal]");
        const track = featured?.querySelector<HTMLElement>("[data-track]");
        const rail = featured?.querySelector<HTMLElement>("[data-rail]");
        const progress = featured?.querySelector<HTMLElement>("[data-progress]");
        let focusListener: ((event: FocusEvent) => void) | undefined;
        const context = gsap.context(scope => {
          gsap.fromTo("[data-hero-copy]", { y: 24, clipPath: "inset(0 0 22% 0)" },
            { y: 0, clipPath: "inset(0 0 0% 0)", duration: .8, ease: "power3.out", clearProps: "transform,clipPath" });
          gsap.fromTo("[data-assembly]", { y: 28, opacity: .45 }, { y: 0, opacity: 1, duration: .8, stagger: .1, ease: "power3.out",
            clearProps: "transform,opacity" });
          const hero = root.querySelector("[data-hero]");
          if (hero && wide.matches) {
            gsap.to("[data-hero-card]", { x: index => (index - 1) * 76, y: index => [60, 24, -46][index],
              rotate: index => [4, 0, -3][index], ease: "none",
              scrollTrigger: { trigger: hero, start: "top top", end: "bottom 26%", scrub: .55 } });
          }
          ScrollTrigger.batch(root.querySelectorAll("[data-reveal]"), {
            once: true, start: "top 91%", batchMax: 5,
            onEnter: group => {
              if (attempt !== revision) return;
              scope.add(() => {
                gsap.fromTo(group, { y: 18, opacity: .78 },
                  { y: 0, opacity: 1, duration: .48, stagger: .07, clearProps: "transform,opacity" });
              });
            },
          });
          const stage = root.querySelector("[data-stage]");
          if (stage) gsap.fromTo("[data-stage-wash]", { opacity: 0 }, { opacity: 1,
            scrollTrigger: { trigger: stage, start: "top bottom", end: "top 35%", scrub: .45 } });

          if (wide.matches && featured && track && rail && progress && track.children.length > 2) {
            featured.dataset.enhanced = "true";
            const distance = () => Math.max(0, track.scrollWidth - rail.clientWidth);
            const shift = gsap.to(track, { x: () => -distance(), ease: "none",
              scrollTrigger: { trigger: featured, start: "top top", end: "bottom bottom",
                scrub: .55, invalidateOnRefresh: true, onUpdate: state => progress.style.setProperty("--progress", String(state.progress)) } });
            focusListener = (event: FocusEvent) => {
              const focused = event.target;
              if (!(focused instanceof HTMLElement) || !shift.scrollTrigger || !distance()) return;
              const box = focused.getBoundingClientRect();
              const boundary = rail.getBoundingClientRect();
              if (box.right <= boundary.right && box.left >= boundary.left) return;
              const offset = focused.closest<HTMLElement>("article")?.offsetLeft ?? 0;
              const scroll = shift.scrollTrigger.start + (Math.min(distance(), offset) / distance()) *
                (shift.scrollTrigger.end - shift.scrollTrigger.start);
              window.scrollTo({ top: scroll });
              shift.progress(Math.min(distance(), offset) / distance());
            };
            track.addEventListener("focusin", focusListener);
          }
        }, root);
        cleanup = () => {
          if (focusListener) track?.removeEventListener("focusin", focusListener);
          context.revert();
          if (featured) delete featured.dataset.enhanced;
          progress?.style.removeProperty("--progress");
        };
      }).catch(() => {});
    }
    activate();
    wide.addEventListener("change", activate);
    preference.addEventListener("change", activate);
    window.addEventListener(motionPreferenceEvent, activate);
    return () => {
      revision++;
      cleanup();
      wide.removeEventListener("change", activate);
      preference.removeEventListener("change", activate);
      window.removeEventListener(motionPreferenceEvent, activate);
    };
  }, [reduced]);
  return <div className={className} ref={target}>{children}</div>;
}
