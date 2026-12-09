"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Plays a scene once when it comes into view. Without JS or under reduced motion the scene simply stands
 * in its final state; "armed" is only set once we know we can play it, so nothing is ever hidden for good.
 */
export function Reveal({ className, children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"idle" | "armed" | "in">("idle");
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
    if (el.getBoundingClientRect().top < window.innerHeight * 0.85) return; // already on screen: leave it as it is
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setState("in");
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px -20% 0px" },
    );
    const arm = requestAnimationFrame(() => {
      setState("armed");
      io.observe(el);
    });
    return () => {
      cancelAnimationFrame(arm);
      io.disconnect();
    };
  }, []);
  return (
    <div ref={ref} className={className} data-scene={state}>
      {children}
    </div>
  );
}
