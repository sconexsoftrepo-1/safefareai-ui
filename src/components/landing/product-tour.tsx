"use client";

import { useState } from "react";
import Image from "next/image";
import { Info, Play } from "lucide-react";
import poster from "@/assets/landing/product-tour-poster.webp";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useReturnFocus } from "@/components/drive-vision/shared/use-return-focus";
import { cn } from "@/lib/utils";
import { PRODUCT_TOUR, SECTION_IDS } from "./landing-content";
import { outlineOnNavyButton, primaryButton } from "./site-ui";

/**
 * The dialog the product tour opens in. With a video configured (PRODUCT_TOUR.src) it plays the video; without one it
 * shows the poster and says the video isn't available. Playback is never simulated.
 */
function TourDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const restoreFocus = useReturnFocus(open);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onCloseAutoFocus={restoreFocus} className="rounded-2xl p-4 sm:max-w-4xl sm:p-6">
        <DialogTitle>SafeFare AI product tour</DialogTitle>
        {PRODUCT_TOUR.src ? (
          <>
            <DialogDescription className="sr-only">Product tour video</DialogDescription>
            <video controls autoPlay playsInline preload="metadata" poster={poster.src} className="aspect-video w-full rounded-xl bg-media-stage">
              <source src={PRODUCT_TOUR.src} type={PRODUCT_TOUR.type} />
              {PRODUCT_TOUR.captions ? <track kind="captions" src={PRODUCT_TOUR.captions} srcLang="en" label="English" default /> : null}
            </video>
          </>
        ) : (
          <>
            <Image
              src={poster}
              alt="SafeFare AI fleet overview with a live map, active trip, safety events and driver monitoring (sample data)"
              sizes="(min-width: 960px) 850px, 100vw"
              className="h-auto w-full rounded-xl border border-line"
            />
            <DialogDescription className="flex items-start gap-2 rounded-xl bg-site-sky px-3.5 py-3 text-sm text-site-navy-2">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
              The product tour video isn&apos;t available yet. This still shows the product interface with sample data.
            </DialogDescription>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function HeroActions() {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-6 flex flex-col gap-3 min-[420px]:flex-row sm:gap-4">
      <button type="button" onClick={() => setOpen(true)} className={cn(primaryButton, "px-4 xl:px-5")}>
        <span className="grid size-6 place-items-center rounded-full bg-white transition-[scale] duration-200 motion-safe:group-hover/btn:scale-[1.15]">
          <Play className="ml-px size-3 fill-site-orange text-site-orange" aria-hidden />
        </span>
        Watch Product Tour
      </button>
      <a href={`#${SECTION_IDS.contact}`} className={cn(outlineOnNavyButton, "px-5 xl:px-7")}>
        Request a Demo
      </a>
      <TourDialog open={open} onOpenChange={setOpen} />
    </div>
  );
}

/** The player bar under the preview. No timecode or progress: there is nothing to play until a video is configured. */
export function TourBar() {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex items-center gap-3 px-1 pt-2.5 text-white">
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Play product tour"
        className="group/play grid size-9 shrink-0 place-items-center rounded-full bg-site-orange transition-[filter,box-shadow] duration-200 hover:shadow-[0_0_0_5px_rgb(241_90_36/0.28)] hover:brightness-110 active:brightness-90 focus-visible:ring-[3px] focus-visible:ring-white/50 focus-visible:outline-none"
      >
        <Play className="ml-0.5 size-4 fill-white transition-[scale] duration-200 motion-safe:group-hover/play:scale-[1.15]" aria-hidden />
      </button>
      <span className="text-[13px] font-semibold whitespace-nowrap">Product tour</span>
      <span className="h-[3px] flex-1 rounded-full bg-white/20 transition-colors duration-300 group-hover:bg-white/35" aria-hidden />
      <span className="text-[12px] whitespace-nowrap text-white/75">Sample data</span>
      <TourDialog open={open} onOpenChange={setOpen} />
    </div>
  );
}
