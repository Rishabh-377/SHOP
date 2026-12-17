"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { motionPreferenceEvent } from "./MotionScene";

export function MotionPreference() {
  const [reduced, setReduced] = useState(false);
  const [system, setSystem] = useState(false);
  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      setSystem(media.matches);
      try {
        const stored = localStorage.getItem("shop-motion") === "reduced";
        setReduced(stored);
        document.documentElement.dataset.motion = stored ? "reduced" : "full";
        window.dispatchEvent(new Event(motionPreferenceEvent));
      } catch {}
    };
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  function toggle() {
    const next = !reduced;
    setReduced(next);
    document.documentElement.dataset.motion = next ? "reduced" : "full";
    try { localStorage.setItem("shop-motion", next ? "reduced" : "full"); } catch {}
    window.dispatchEvent(new Event(motionPreferenceEvent));
  }
  return <button type="button" className="shop-motion-control" disabled={system} aria-pressed={reduced || system} onClick={toggle}>
    {system ? "Reduced motion · device setting" : reduced ? "Motion: reduced" : "Motion: full"}
  </button>;
}

export function MotionMarquee({ children, enabled }: { children: string; enabled: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    const element = root.current;
    if (!element || !enabled || !("IntersectionObserver" in window)) return;
    let visible = false;
    const sync = () => { element.dataset.play = visible && !document.hidden ? "true" : "false"; };
    let observer: IntersectionObserver | undefined;
    try {
      observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync(); });
      observer.observe(element);
      element.dataset.ready = "true";
    } catch {
      observer?.disconnect();
      return;
    }
    document.addEventListener("visibilitychange", sync);
    return () => {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", sync);
      delete element.dataset.ready;
      delete element.dataset.play;
    };
  }, [enabled]);
  return <div className="shop-marquee" ref={root} data-paused={paused}>
    <div className="shop-marquee-lane">
      <span>{children}</span>
      {enabled && <span className="shop-marquee-copy" aria-hidden="true">{children} <i>✳</i> {children} <i>✳</i> {children}</span>}
    </div>
    {enabled && <button className="shop-marquee-toggle" type="button" onClick={() => setPaused(!paused)}
      aria-label={paused ? "Play marquee" : "Pause marquee"}>{paused ? <Play size={17} /> : <Pause size={17} />}</button>}
  </div>;
}
