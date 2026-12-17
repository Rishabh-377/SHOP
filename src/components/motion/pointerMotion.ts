const targetSelector = "[data-pointer-surface]";
const containerSelector = "[data-pointer-container]";

type Surface = {
  x: number; y: number; dx: number; dy: number;
  aimX: number; aimY: number; active: boolean; width: number; height: number;
};

export function bindPointerMotion(root: HTMLElement) {
  const fine = matchMedia("(hover: hover) and (pointer: fine)");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const surfaces = new Map<HTMLElement, Surface>();
  let frame = 0;
  let lastTime = 0;
  let position: { clientX: number; clientY: number } | null = null;
  let resample = false;

  function clear(element: HTMLElement) {
    element.style.removeProperty("--pointer-x");
    element.style.removeProperty("--pointer-y");
    element.style.removeProperty("--pointer-left");
    element.style.removeProperty("--pointer-top");
    delete element.dataset.pointerLive;
  }

  function reset() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    lastTime = 0;
    position = null;
    resample = false;
    surfaces.forEach((_, element) => clear(element));
    surfaces.clear();
  }

  function sync() {
    reset();
    const enabled = fine.matches && !reduced.matches && !document.hidden && !document.documentElement.dataset.overlay &&
      !root.closest('[data-motion="reduced"]');
    if (enabled) root.dataset.pointerReady = "true";
    else delete root.dataset.pointerReady;
  }

  function render(time: number) {
    frame = 0;
    const step = lastTime ? Math.min((time - lastTime) / 16.7, 2) : 1;
    lastTime = time;
    if (resample && position) {
      const { clientX, clientY } = position;
      const target = document.elementFromPoint(clientX, clientY);
      resample = false;
      surfaces.forEach(surface => { surface.active = false; surface.aimX = 0; surface.aimY = 0; });
      if (target instanceof Element && root.contains(target)) {
        for (const selector of [targetSelector, containerSelector]) {
          const element = target.closest<HTMLElement>(selector);
          if (!element || !root.contains(element)) continue;
          const bounds = element.getBoundingClientRect();
          if (!bounds.width || !bounds.height) continue;
          const surface = surfaces.get(element) ?? { x: 0, y: 0, dx: 0, dy: 0, aimX: 0, aimY: 0, active: false, width: bounds.width, height: bounds.height };
          surface.width = bounds.width;
          surface.height = bounds.height;
          surface.active = true;
          surface.aimX = Math.min(1, Math.max(-1, (clientX - bounds.left) / bounds.width * 2 - 1));
          surface.aimY = Math.min(1, Math.max(-1, (clientY - bounds.top) / bounds.height * 2 - 1));
          surfaces.set(element, surface);
        }
      } else {
        position = null;
      }
    }

    let moving = false;
    for (const [element, surface] of surfaces) {
      const damping = .68 ** step;
      surface.dx = (surface.dx + (surface.aimX - surface.x) * .17 * step) * damping;
      surface.dy = (surface.dy + (surface.aimY - surface.y) * .17 * step) * damping;
      surface.x += surface.dx * step;
      surface.y += surface.dy * step;
      const settled = Math.max(Math.abs(surface.dx), Math.abs(surface.dy),
        Math.abs(surface.aimX - surface.x), Math.abs(surface.aimY - surface.y)) < .003;
      if (settled && !surface.active) {
        clear(element);
        surfaces.delete(element);
        continue;
      }
      element.dataset.pointerLive = String(surface.active);
      element.style.setProperty("--pointer-x", (settled ? surface.aimX : surface.x).toFixed(3));
      element.style.setProperty("--pointer-y", (settled ? surface.aimY : surface.y).toFixed(3));
      if (element.matches("[data-cursor-follow],[data-spotlight]")) {
        element.style.setProperty("--pointer-left", ((surface.x + 1) * surface.width / 2).toFixed(1) + "px");
        element.style.setProperty("--pointer-top", ((surface.y + 1) * surface.height / 2).toFixed(1) + "px");
      }
      moving ||= !settled;
    }
    if (moving) frame = requestAnimationFrame(render);
    else lastTime = 0;
  }

  function pointerMove(event: PointerEvent) {
    if (!root.dataset.pointerReady || (event.pointerType !== "mouse" && event.pointerType !== "pen")) return;
    position = { clientX: event.clientX, clientY: event.clientY };
    revisitPointer();
  }

  function revisitPointer() {
    if (!position) return;
    resample = true;
    if (!frame) frame = requestAnimationFrame(render);
  }

  function pointerLeave() {
    position = null;
    resample = false;
    surfaces.forEach(surface => { surface.active = false; surface.aimX = 0; surface.aimY = 0; });
    if (surfaces.size && !frame) frame = requestAnimationFrame(render);
  }

  sync();
  root.addEventListener("pointerover", pointerMove, { passive: true });
  root.addEventListener("pointermove", pointerMove, { passive: true });
  root.addEventListener("pointerleave", pointerLeave);
  root.addEventListener("pointercancel", reset);
  window.addEventListener("scroll", revisitPointer, { passive: true });
  window.addEventListener("blur", reset);
  window.addEventListener("resize", reset, { passive: true });
  window.addEventListener("shop-motion-preference", sync);
  window.addEventListener("shop-overlay-change", sync);
  document.addEventListener("visibilitychange", sync);
  fine.addEventListener("change", sync);
  reduced.addEventListener("change", sync);
  return () => {
    reset();
    delete root.dataset.pointerReady;
    root.removeEventListener("pointerover", pointerMove);
    root.removeEventListener("pointermove", pointerMove);
    root.removeEventListener("pointerleave", pointerLeave);
    root.removeEventListener("pointercancel", reset);
    window.removeEventListener("scroll", revisitPointer);
    window.removeEventListener("blur", reset);
    window.removeEventListener("resize", reset);
    window.removeEventListener("shop-motion-preference", sync);
    window.removeEventListener("shop-overlay-change", sync);
    document.removeEventListener("visibilitychange", sync);
    fine.removeEventListener("change", sync);
    reduced.removeEventListener("change", sync);
  };
}
