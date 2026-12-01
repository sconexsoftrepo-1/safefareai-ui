"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { LOGIN_PATH, NAV_LINKS, SECTION_IDS } from "./landing-content";
import { Container, SiteLogo, arrowOnHover, outlineOnNavyButton, primaryButton } from "./site-ui";

const FOCUS = "rounded-lg focus-visible:ring-[3px] focus-visible:ring-white/45 focus-visible:outline-none";
const CONTACT = { label: "Contact", href: `#${SECTION_IDS.contact}` };

/** The "#id" of the navigation section crossing the upper part of the screen, or null (hero, footer). */
function useActiveSection(): string | null {
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    if (!("IntersectionObserver" in window)) return;
    const visible = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) visible.add(`#${e.target.id}`);
          else visible.delete(`#${e.target.id}`);
        }
        setActive([...NAV_LINKS, CONTACT].find((l) => visible.has(l.href))?.href ?? null);
      },
      // A thin band near the top of the screen, just under where a section lands when its link is used.
      { rootMargin: "-18% 0px -81% 0px" }
    );
    for (const l of [...NAV_LINKS, CONTACT]) {
      const section = document.querySelector(l.href);
      if (section) observer.observe(section);
    }
    return () => observer.disconnect();
  }, []);
  return active;
}

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const active = useActiveSection();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      toggle.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-site-navy text-white">
      <Container className="flex h-[68px] items-center gap-2 sm:gap-4 lg:h-[76px]">
        <a href="#top" className={FOCUS} aria-label="SafeFare AI home">
          <SiteLogo />
        </a>
        <span className="ml-4 hidden h-8 w-px bg-white/30 xl:ml-8 xl:block" aria-hidden />

        <nav aria-label="Main" className="hidden flex-1 items-center justify-center gap-0 lg:flex xl:justify-start xl:gap-4 xl:pl-6">
          {NAV_LINKS.map((l) => (
            <a
              key={l.label}
              href={l.href}
              aria-current={active === l.href ? "location" : undefined}
              className={cn(
                FOCUS,
                "relative px-2.5 py-2 text-[15px] font-medium text-white/85 transition-colors duration-200 hover:text-white xl:px-3",
                "after:absolute after:inset-x-2.5 after:bottom-0.5 after:h-0.5 after:origin-left after:scale-x-0 after:rounded-full after:bg-site-orange after:transition-[scale] after:duration-[250ms] hover:after:scale-x-100 xl:after:inset-x-3",
                "aria-[current]:text-white aria-[current]:after:scale-x-100"
              )}
            >
              {l.label}
            </a>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-1 sm:gap-3">
          <a href={CONTACT.href} className={cn(outlineOnNavyButton, "hidden h-11 px-5 text-sm sm:inline-flex xl:px-7")}>
            {CONTACT.label}
          </a>
          <Link href={LOGIN_PATH} prefetch={false} className={cn(primaryButton, "h-10 px-3.5 text-sm sm:h-11 sm:px-6")}>
            Sign in
            <ArrowRight className={cn(arrowOnHover, "hidden size-4 sm:block")} aria-hidden />
          </Link>
          <button
            ref={toggle}
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-controls="site-menu"
            aria-label={open ? "Close menu" : "Open menu"}
            className={cn(FOCUS, "-mr-2 grid size-10 shrink-0 place-items-center text-white lg:hidden")}
          >
            {open ? <X className="size-6" aria-hidden /> : <Menu className="size-6" aria-hidden />}
          </button>
        </div>
      </Container>

      {/* Always rendered so it can fade both ways; while closed it is inert and invisible. */}
      <nav
        id="site-menu"
        aria-label="Mobile"
        inert={!open}
        className={cn(
          "absolute inset-x-0 top-full border-b border-white/10 bg-site-navy shadow-pop transition-[opacity,translate,visibility] duration-[220ms] ease-dv lg:hidden",
          open ? "visible translate-y-0 opacity-100" : "pointer-events-none invisible opacity-0 motion-safe:-translate-y-2"
        )}
      >
        <Container className="flex flex-col py-3">
          {[...NAV_LINKS, CONTACT].map((l) => (
            <a
              key={l.label}
              href={l.href}
              aria-current={active === l.href ? "location" : undefined}
              onClick={() => setOpen(false)}
              className={cn(FOCUS, "px-1 py-3 text-base font-medium text-white/95 transition-colors aria-[current]:text-[#ff8a5c]")}
            >
              {l.label}
            </a>
          ))}
        </Container>
      </nav>
    </header>
  );
}
