"use client";

import { useEffect, useRef, useState } from "react";
import { countText, parseCount } from "./count-up-model";

const DURATION_MS = 1200;

/**
 * An approved metric that counts up once, when it first comes into view. Only rendered for a real `value`
 * (PLATFORM_METRICS); placeholders are plain text. The final text is what is rendered on the server, what assistive
 * technology reads, and what reserves the width, so nothing shifts and nothing is lost without JavaScript.
 */
export function MetricValue({ value }: { value: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [text, setText] = useState(value);

  useEffect(() => {
    const el = ref.current;
    const target = parseCount(value);
    if (!el || !target || !("IntersectionObserver" in window) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let frame = 0;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) {
        setText(countText(value, target, 0)); // off screen: wait at zero, so it never flashes the final value first
        return;
      }
      observer.disconnect();
      const start = performance.now();
      const step = (now: number) => {
        const progress = (now - start) / DURATION_MS;
        setText(countText(value, target, progress));
        if (progress < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [value]);

  return (
    <span ref={ref} className="relative inline-block tabular">
      <span className="opacity-0">{value}</span>
      <span className="absolute inset-0" aria-hidden>
        {text}
      </span>
    </span>
  );
}
