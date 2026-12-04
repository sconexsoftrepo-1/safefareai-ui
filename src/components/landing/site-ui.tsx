import { cn } from "@/lib/utils";

const button =
  "group/btn inline-flex h-12 items-center justify-center gap-2 rounded-xl px-6 text-[15px] font-semibold whitespace-nowrap transition-[translate,background-color,border-color,filter,box-shadow] duration-200 focus-visible:ring-[3px] focus-visible:outline-none active:brightness-90 active:duration-75 motion-safe:hover:-translate-y-0.5 motion-safe:active:translate-y-0";

/** An arrow that slides right with its button (group/btn) or card (group). */
export const arrowOnHover = "transition-[translate] duration-[250ms] motion-safe:group-hover:translate-x-1 motion-safe:group-hover/btn:translate-x-1";

export const primaryButton = `${button} bg-linear-to-b from-site-orange to-[#dd4913] text-white shadow-[0_10px_22px_-12px_rgb(241_90_36/0.8)] hover:shadow-[0_14px_26px_-12px_rgb(241_90_36/0.9)] hover:brightness-[1.07] focus-visible:ring-site-orange/45`;
export const outlineOnNavyButton = `${button} border-[1.5px] border-white/85 text-white hover:bg-white/10 focus-visible:ring-white/45`;

/** The public wordmark: the sign-in screen's car-and-signal glyph on the orange tile from the reference. */
export function SiteLogo({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5 sm:gap-3", className)}>
      <LogoTile className="size-10 rounded-[10px] lg:size-12 lg:rounded-xl" />
      <span className="leading-none">
        <span className="block text-[19px] font-bold tracking-[-0.02em] whitespace-nowrap text-white italic sm:text-[21px] lg:text-[25px]">
          SafeFare <span className="text-site-orange">AI</span>
        </span>
        <span className="mt-1 block text-[9.5px] font-medium whitespace-nowrap text-white/90 italic sm:text-[10.5px] lg:text-[11.5px]">Smarter Fleet. Safer Journey.</span>
      </span>
    </span>
  );
}

export function LogoTile({ className }: { className?: string }) {
  return (
    <span className={cn("grid shrink-0 place-items-center bg-linear-to-b from-[#ff7a3c] to-site-orange text-white", className)} aria-hidden>
      <svg viewBox="0 0 48 48" className="size-[74%]" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M17 12a10 10 0 0 1 14 0M20.5 15.5a5 5 0 0 1 7 0" />
        <path d="M11 33v-6l3-7h20l3 7v6z" fill="currentColor" stroke="none" />
        <path d="M11 33v4M37 33v4" />
        <circle cx="17" cy="29" r="1.8" className="fill-site-orange" stroke="none" />
        <circle cx="31" cy="29" r="1.8" className="fill-site-orange" stroke="none" />
      </svg>
    </span>
  );
}

/** Width and side padding shared by every section. */
export function Container({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("mx-auto w-full max-w-[1440px] px-4 sm:px-8 lg:px-12 xl:px-16", className)}>{children}</div>;
}

/** The short orange rule under / beside headings in the reference. */
export function Rule({ className }: { className?: string }) {
  return <span className={cn("block h-[3px] w-12 rounded-full bg-site-orange", className)} aria-hidden />;
}

export function SectionHeading({ id, title, text }: { id: string; title: string; text?: string }) {
  return (
    <div>
      <h2 id={id} className="text-[26px] leading-tight font-bold tracking-[-0.025em] text-site-navy sm:text-[32px] xl:text-[36px]">
        {title}
      </h2>
      {text ? <p className="mt-2 max-w-2xl text-[15px] text-site-text sm:text-base">{text}</p> : null}
    </div>
  );
}
