"use client";

import { useEffect } from "react";

const ATTRIBUTES = ["data-reveal", "data-reveal-group"] as const;

/**
 * Entrances for the blocks marked data-reveal (one block) or data-reveal-group (its children, staggered); the motion is in
 * landing-motion.css. Each plays once. Blocks already on screen when the page loads are left alone, and with reduced
 * motion or no IntersectionObserver nothing is touched, so content can't be left hidden.
 */
export function RevealObserver() {
  useEffect(() => {
    if (!("IntersectionObserver" in window) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const set = (el: Element, state: "pending" | "in") => {
      for (const name of ATTRIBUTES) if (el.hasAttribute(name)) el.setAttribute(name, state);
    };
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          set(e.target, "in");
          observer.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -10% 0px" }
    );
    const waiting = [...document.querySelectorAll('.site-root :is([data-reveal=""], [data-reveal-group=""])')].filter((el) => el.getBoundingClientRect().top >= window.innerHeight);
    for (const el of waiting) {
      set(el, "pending");
      observer.observe(el);
    }
    return () => {
      observer.disconnect();
      for (const el of waiting) for (const name of ATTRIBUTES) if (el.getAttribute(name) === "pending") el.setAttribute(name, "");
    };
  }, []);

  return null;
}
