"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { bindPointerMotion } from "./pointerMotion";

const desktop = "(min-width: 1024px) and (min-height: 630px) and (pointer: fine)";
export const motionPreferenceEvent = "shop-motion-preference";

export function MotionScene({ children, className, reduced = false, pointer = false }: {
  children: ReactNode; className?: string; reduced?: boolean; pointer?: boolean;
}) {
  const target = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (pointer && !reduced && target.current) return bindPointerMotion(target.current);
  }, [pointer, reduced]);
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
      if (reduced || preference.matches || root.closest('[data-motion="reduced"]') ||
          !root.querySelector("[data-hero-copy],[data-assembly],[data-hero-card],[data-reveal],[data-type-reveal],[data-story-image],[data-scroll-accent],[data-stage-wash],[data-horizontal]")) return;
      void Promise.all([import("gsap"), import("gsap/ScrollTrigger")]).then(([{ gsap }, { ScrollTrigger }]) => {
        if (attempt !== revision) return;
        gsap.registerPlugin(ScrollTrigger);
        const featured = root.querySelector<HTMLElement>("[data-horizontal]");
        const track = featured?.querySelector<HTMLElement>("[data-track]");
        const rail = featured?.querySelector<HTMLElement>("[data-rail]");
        const progress = featured?.querySelector<HTMLElement>("[data-progress]");
        let focusListener: ((event: FocusEvent) => void) | undefined;
        const context = gsap.context(() => {}, root);
        cleanup = () => {
          if (focusListener) track?.removeEventListener("focusin", focusListener);
          context.revert();
          if (featured) delete featured.dataset.enhanced;
          progress?.style.removeProperty("--progress");
        };
        context.add(scope => {
          const heroCopy = root.querySelector("[data-hero-copy]");
          const assembly = root.querySelectorAll("[data-assembly]");
          const cards = root.querySelectorAll("[data-hero-card]");
          if (heroCopy) gsap.fromTo(heroCopy, { y: 24, clipPath: "inset(0 0 22% 0)" },
            { y: 0, clipPath: "inset(0 0 0% 0)", duration: .8, ease: "power3.out", clearProps: "transform,clipPath" });
          if (assembly.length) gsap.fromTo(assembly, { y: 28, opacity: .45 }, { y: 0, opacity: 1, duration: .8, stagger: .1, ease: "power3.out",
            clearProps: "transform,opacity" });
          const hero = root.querySelector("[data-hero]");
          if (hero && cards.length && wide.matches) {
            const layers = Array.from(hero.querySelectorAll("[data-card-velocity]"));
            const returnToRest = layers.map(layer => gsap.quickTo(layer, "y", { duration: .55, ease: "power3.out" }));
            const settle = () => returnToRest.forEach(move => move(0));
            const idle = gsap.delayedCall(.13, settle).pause();
            const visibility = () => {
              if (!document.hidden) return;
              idle.pause();
              settle();
            };
            document.addEventListener("visibilitychange", visibility);
            scope.add(() => () => document.removeEventListener("visibilitychange", visibility));
            ScrollTrigger.create({
              trigger: hero, start: "top top", end: "bottom 26%",
              onUpdate: state => {
                if (document.hidden) return;
                const drift = gsap.utils.clamp(-13, 13, state.getVelocity() / 155);
                returnToRest.forEach((move, index) => move(drift * (index + 1) / 3));
                idle.restart(true);
              },
              onLeave: settle, onLeaveBack: settle,
            });
            gsap.to(cards, { x: index => (index - 1) * 76, y: index => [60, 24, -46][index],
              rotate: index => [4, 0, -3][index], ease: "none",
              scrollTrigger: { trigger: hero, start: "top top", end: "bottom 26%", scrub: .55 } });
          }
          ScrollTrigger.batch(root.querySelectorAll("[data-reveal]"), {
            once: true, start: "top 91%", batchMax: 6,
            onEnter: group => {
              if (attempt !== revision) return;
              scope.add(() => {
                gsap.fromTo(group, { y: 22, opacity: .8 },
                  { y: 0, opacity: 1, duration: .56, stagger: .075, ease: "power2.out", clearProps: "transform,opacity" });
              });
            },
          });
          for (const heading of root.querySelectorAll("[data-type-reveal]")) {
            gsap.fromTo(heading, { y: 14, clipPath: "inset(0 0 20% 0)" },
              { y: 0, clipPath: "inset(0 0 0% 0)", immediateRender: false,
                scrollTrigger: { trigger: heading, start: "top 99%", end: "top 72%", scrub: .35 } });
          }
          for (const media of root.querySelectorAll("[data-story-image]")) {
            const photo = media.querySelector("[data-story-photo]");
            if (!photo) continue;
            gsap.fromTo(media, { clipPath: "inset(7% 3% 7% 3% round 24px)" },
              { clipPath: "inset(0% 0% 0% 0% round 24px)", immediateRender: false,
                scrollTrigger: { trigger: media, start: "top 99%", end: "top 63%", scrub: .38 } });
            if (wide.matches) gsap.fromTo(photo, { yPercent: -4, scale: 1.1 },
              { yPercent: 4, scale: 1.1, ease: "none", immediateRender: false,
                scrollTrigger: { trigger: media, start: "top bottom", end: "bottom top", scrub: .6 } });
          }
          for (const accent of root.querySelectorAll("[data-scroll-accent]")) {
            gsap.to(accent, { rotation: 72, ease: "none",
              scrollTrigger: { trigger: accent.parentElement, start: "top bottom", end: "bottom top", scrub: .55 } });
          }
          const stage = root.querySelector("[data-stage-wash]")?.parentElement;
          if (stage) gsap.fromTo("[data-stage-wash]", { opacity: .12 }, { opacity: 1, ease: "none", immediateRender: false,
            scrollTrigger: { trigger: stage, start: "top bottom", end: "top 24%", scrub: .62 } });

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
        });
      }).catch(() => { if (attempt === revision) cleanup(); });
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
