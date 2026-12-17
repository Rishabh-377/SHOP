import type { gsap as Gsap } from "gsap";
import type { ScrollTrigger as Trigger } from "gsap/ScrollTrigger";

export function enhanceShowcase(section: HTMLElement, gsap: typeof Gsap, ScrollTrigger: typeof Trigger) {
  const sticky = section.querySelector<HTMLElement>(".shop-showcase-sticky");
  const rail = section.querySelector<HTMLElement>("[data-rail]");
  const track = section.querySelector<HTMLElement>("[data-track]");
  const progress = section.querySelector<HTMLElement>("[data-progress]");
  if (!sticky || !rail || !track || !progress || track.children.length < 3) return () => {};

  let context: ReturnType<typeof gsap.context> | undefined;
  let trigger: ReturnType<typeof ScrollTrigger.create> | undefined;
  let distance = 0;
  let signature = "";
  let frame = 0;
  let disposed = false;
  function clear() {
    context?.revert();
    context = undefined;
    trigger = undefined;
    delete section.dataset.enhanced;
    section.style.removeProperty("--showcase-travel");
    section.style.removeProperty("--showcase-height");
    progress!.style.removeProperty("--progress");
  }
  function measure() {
    frame = 0;
    if (disposed) return;
    const style = getComputedStyle(rail!);
    const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    const travel = Math.max(0, Math.ceil(track!.scrollWidth + padding - rail!.clientWidth));
    const height = Math.ceil(sticky!.getBoundingClientRect().height);
    const top = 84;
    const fits = window.innerWidth >= 1024 && height + top + 12 <= window.innerHeight && travel > 0 &&
      matchMedia("(pointer: fine)").matches;
    const next = [travel, height, fits, rail!.clientWidth].join(":");
    if (signature === next) return;
    signature = next;
    clear();
    distance = travel;
    if (!fits) return;
    section.style.setProperty("--showcase-travel", distance + "px");
    section.style.setProperty("--showcase-height", height + "px");
    section.dataset.enhanced = "true";
    context = gsap.context(() => {
      const animation = gsap.to(track!, { x: -distance, ease: "none", scrollTrigger: {
        trigger: section, start: "top 84px", end: "+=" + distance, scrub: .45,
        onUpdate: state => progress!.style.setProperty("--progress", String(state.progress)),
      } });
      trigger = animation.scrollTrigger;
    }, section);
    ScrollTrigger.refresh();
  }
  function schedule() { if (!frame && !disposed) frame = requestAnimationFrame(measure); }
  function focus(event: FocusEvent) {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !trigger || !distance) return;
    const card = target.closest<HTMLElement>("article");
    if (!card) return;
    const box = card.getBoundingClientRect();
    const bounds = rail!.getBoundingClientRect();
    if (box.left >= bounds.left && box.right <= bounds.right) return;
    const offset = card.offsetLeft + card.offsetWidth / 2 - rail!.clientWidth / 2;
    const fraction = Math.max(0, Math.min(1, offset / distance));
    window.scrollTo({ top: trigger.start + fraction * (trigger.end - trigger.start), behavior: "instant" });
    trigger.update();
  }
  const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : undefined;
  observer?.observe(sticky);
  observer?.observe(rail);
  observer?.observe(track);
  window.addEventListener("resize", schedule, { passive: true });
  track.addEventListener("focusin", focus);
  schedule();
  return () => {
    disposed = true;
    if (frame) cancelAnimationFrame(frame);
    observer?.disconnect();
    window.removeEventListener("resize", schedule);
    track.removeEventListener("focusin", focus);
    clear();
  };
}
