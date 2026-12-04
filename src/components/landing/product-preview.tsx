import { BusFront, CircleUserRound, FileChartColumn, LayoutGrid, Radar, Route, ShieldAlert, ShieldCheck, Smartphone, UserRound, UsersRound, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { DriverCam } from "./feature-previews";
import { SampleMap } from "./sample-map";
import { LogoTile } from "./site-ui";

/**
 * The hero's product preview: SafeFare AI's own modules drawn with sample data. Nothing here is live or a customer's.
 * Sizes are in em on a container-relative font size, so the whole preview scales like an image.
 */
const MENU: { label: string; icon: LucideIcon }[] = [
  { label: "Fleet Overview", icon: LayoutGrid },
  { label: "Live Monitoring", icon: Radar },
  { label: "Trips & Tracking", icon: Route },
  { label: "Safety & Alerts", icon: ShieldCheck },
  { label: "Drivers & Workforce", icon: UsersRound },
  { label: "Reports", icon: FileChartColumn },
  { label: "Devices & Assets", icon: BusFront },
];

const KPIS: { label: string; value: string; icon: LucideIcon; className: string }[] = [
  { label: "Vehicles", value: "24", icon: BusFront, className: "bg-[#e8f0fe] text-[#2f6fe4]" },
  { label: "Trips today", value: "36", icon: Route, className: "bg-[#eeeafc] text-[#7a5bd6]" },
  { label: "Safety events", value: "3", icon: ShieldAlert, className: "bg-[#fdebe4] text-site-orange" },
  { label: "On shift", value: "18", icon: UserRound, className: "bg-[#e0f5ee] text-[#0f8f7f]" },
];

const EVENTS: { label: string; vehicle: string; icon: LucideIcon }[] = [
  { label: "Drowsiness", vehicle: "Bus 07", icon: CircleUserRound },
  { label: "Phone usage", vehicle: "Cab 12", icon: Smartphone },
];

const CARD = "rounded-[.7em] border border-[#e6ebf2] bg-white";

export function ProductPreview({ className }: { className?: string }) {
  return (
    <div className={cn("@container overflow-hidden", className)} role="img" aria-label="SafeFare AI product preview with sample data: fleet overview, live vehicle map, active trip, safety events and driver monitoring">
      <div className="flex h-full text-[2.1cqw] leading-tight text-site-navy @min-[440px]:text-[1.5cqw]" aria-hidden>
        <div className="hidden w-[23%] shrink-0 flex-col gap-[.4em] bg-[#061a33] p-[1em] text-white @min-[440px]:flex">
          <div className="mb-[.6em] flex items-center gap-[.6em] px-[.2em] text-[1.15em] font-bold italic">
            <LogoTile className="size-[1.7em] rounded-[.4em]" />
            <span>
              SafeFare <span className="text-site-orange">AI</span>
            </span>
          </div>
          {MENU.map((m, i) => (
            <div key={m.label} className={cn("flex items-center gap-[.75em] rounded-[.5em] px-[.75em] py-[.62em] font-medium whitespace-nowrap", i === 0 ? "bg-site-orange text-white" : "text-white/80")}>
              <m.icon className="size-[1.25em] shrink-0" strokeWidth={1.8} />
              {m.label}
            </div>
          ))}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-[.7em] bg-site-bg p-[1em]">
          <div className="flex items-center justify-between">
            <span className="text-[1.25em] font-bold">Fleet Overview</span>
            <span className="rounded-full bg-[#dbe8f6] px-[.8em] py-[.3em] text-[.85em] font-semibold text-site-navy-2">Sample data</span>
          </div>
          <div className="grid grid-cols-4 gap-[.7em]">
            {KPIS.map((k) => (
              <div key={k.label} className={cn(CARD, "flex items-center gap-[.7em] p-[.65em]")}>
                <span className={cn("grid size-[2.4em] shrink-0 place-items-center rounded-[.6em]", k.className)}>
                  <k.icon className="size-[1.35em]" strokeWidth={2} />
                </span>
                <span className="min-w-0">
                  <span className="block text-[1.35em] font-bold">{k.value}</span>
                  <span className="block text-[.82em] whitespace-nowrap text-site-text">{k.label}</span>
                </span>
              </div>
            ))}
          </div>
          <div className="grid min-h-0 flex-1 grid-cols-[1.75fr_1fr] gap-[.7em]">
            <div className={cn(CARD, "relative overflow-hidden")}>
              <SampleMap className="absolute inset-0 size-full" />
              <span className="absolute top-[.6em] left-[.6em] flex items-center gap-[.5em] rounded-full bg-white px-[.8em] py-[.35em] text-[.9em] font-semibold shadow-sm">
                <span className="size-[.6em] rounded-full bg-[#1fa35c]" />
                Live map
              </span>
            </div>
            <div className="flex min-h-0 flex-col gap-[.6em]">
              <div className={cn(CARD, "p-[.65em]")}>
                <div className="flex items-center justify-between font-bold">
                  Active trip
                  <span className="rounded-[.35em] bg-[#dcf3e6] px-[.6em] py-[.15em] text-[.82em] text-[#1d6b45]">On route</span>
                </div>
                <div className="mt-[.3em] text-[.92em] font-semibold whitespace-nowrap">Bus 07 · Depot → Airport</div>
                <div className="mt-[.45em] h-[.4em] rounded-full bg-site-sky">
                  <div className="h-full w-3/5 rounded-full bg-site-teal" />
                </div>
                <div className="mt-[.35em] text-[.85em] text-site-text">Stop 4 of 6 · 42 km/h</div>
              </div>
              <div className={cn(CARD, "p-[.65em]")}>
                <div className="font-bold">Safety events</div>
                {EVENTS.map((e) => (
                  <div key={e.label} className="mt-[.35em] flex items-center gap-[.5em] text-[.9em] whitespace-nowrap">
                    <e.icon className="size-[1.2em] shrink-0 text-site-orange" />
                    <span className="font-medium">{e.label}</span>
                    <span className="ml-auto text-site-text">{e.vehicle}</span>
                  </div>
                ))}
              </div>
              <div className={cn(CARD, "relative min-h-0 flex-1 overflow-hidden")}>
                <DriverCam className="absolute inset-0 size-full" />
                <span className="absolute top-[.5em] left-[.5em] rounded-[.35em] bg-site-navy/85 px-[.6em] py-[.2em] text-[.82em] font-semibold text-white">Driver monitoring</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
