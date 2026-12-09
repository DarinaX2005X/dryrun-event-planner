"use client";

import { useEffect, useRef } from "react";

/**
 * A follow spot over the first screen: a soft pool of the stage's tungsten light that drifts after the pointer.
 * Fine pointers only, still under reduced motion. Decorative, so it never takes pointer events.
 */
export function FollowSpot() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    const host = el?.parentElement;
    if (!el || !host) return;
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!fine || still) return;
    let frame = 0;
    let x = 0;
    let y = 0;
    const move = (e: PointerEvent) => {
      const box = host.getBoundingClientRect();
      x = e.clientX - box.left;
      y = e.clientY - box.top;
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          el.style.transform = `translate(${x}px, ${y}px)`;
          el.dataset.on = "true";
        });
    };
    const leave = () => {
      delete el.dataset.on;
    };
    host.addEventListener("pointermove", move);
    host.addEventListener("pointerleave", leave);
    return () => {
      host.removeEventListener("pointermove", move);
      host.removeEventListener("pointerleave", leave);
      cancelAnimationFrame(frame);
    };
  }, []);
  return <span ref={ref} className="lp-spot" aria-hidden="true" />;
}
