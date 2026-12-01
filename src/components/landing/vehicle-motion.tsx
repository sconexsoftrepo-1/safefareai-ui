"use client";

import { useState } from "react";
import type { VehicleKey } from "./landing-content";

/** Vehicles that make one full turn when pointed at or focused; the others tilt (landing-motion.css). */
const TURNS: Partial<Record<VehicleKey, true>> = { bus: true };

/**
 * One vehicle of the hero showcase: a link to its fleet solution whose contents move on hover and keyboard focus.
 *
 * `children` is the vehicle's media and is the replacement point. Today it is a flat cutout, so the turn is an image
 * effect: half-way round it shows the same picture mirrored, not the vehicle's real other side. To show the real thing,
 * pass a 3D canvas or a multi-angle viewer as `children` and remove the vehicle from TURNS.
 */
export function VehicleMotion({ kind, href, label, style, children }: { kind: VehicleKey; href: string; label: string; style: React.CSSProperties; children: React.ReactNode }) {
  const [turning, setTurning] = useState(false);

  // One turn per entry. It always completes (leaving mid-turn doesn't snap it back) and never repeats while the pointer stays.
  const turn = () => {
    if (TURNS[kind] && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) setTurning(true);
  };

  return (
    <a
      href={href}
      aria-label={label}
      data-kind={kind}
      style={style}
      className="site-vehicle absolute block rounded-2xl focus-visible:ring-[3px] focus-visible:ring-white/70 focus-visible:outline-none"
      // Touch has no hover: a tap just follows the link.
      onPointerEnter={(e) => e.pointerType === "mouse" && turn()}
      onFocus={(e) => e.currentTarget.matches(":focus-visible") && turn()}
    >
      <span className="site-vehicle-body relative block">
        <span className="site-vehicle-turn block" data-turning={turning || undefined} onAnimationEnd={() => setTurning(false)}>
          {children}
        </span>
      </span>
    </a>
  );
}
