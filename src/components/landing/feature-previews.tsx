import { CircleGauge, Play, ShieldAlert, Thermometer, UserRound, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import type { FeatureKey } from "./landing-content";
import { SampleMap } from "./sample-map";

/** Drawn in-cab camera view: a driver figure with the detection frame. Not a photo of anyone. */
export function DriverCam({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 200 110" preserveAspectRatio="xMidYMid slice" className={cn("block", className)} aria-hidden>
      <rect width="200" height="110" fill="#22354d" />
      <path d="M0 0h62l-18 70H0Z" fill="#7fa6c9" />
      <path d="M140 0h60v62l-44-4Z" fill="#8db2d2" />
      <path d="M62 0h78l16 58-8 52H30l14-40Z" fill="#1b2a3f" />
      <rect x="74" y="20" width="54" height="50" rx="14" fill="#31455f" />
      <path d="M58 110c2-26 16-36 42-36s42 10 44 36Z" fill="#3d5878" />
      <path d="M92 66h17v13c-5 5-12 5-17 0Z" fill="#b9835f" />
      <ellipse cx="100.5" cy="50" rx="17" ry="21" fill="#c99470" />
      <path d="M83 48c-2-18 8-25 18-25s19 7 17 25c-3-8-7-12-17-12s-15 4-18 12Z" fill="#20252e" />
      <path d="M90 51h7M104 51h7" stroke="#3a2a20" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M96 62c3 1.5 6 1.5 9 0" stroke="#7d4f38" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      <path d="M112 74 84 110h9l26-32Z" fill="#17212f" />
      <ellipse cx="62" cy="104" rx="30" ry="20" fill="none" stroke="#0e1825" strokeWidth="5" />
      <path d="M76 34v-9h9M116 25h9v9M125 70v9h-9M85 79h-9v-9" fill="none" stroke="var(--dv-site-teal)" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

function Frame({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <div className="flex size-full flex-col overflow-hidden rounded-lg border border-[#dfe6ef] bg-white text-site-navy" aria-hidden>
      <div className="flex h-4 shrink-0 items-center gap-1.5 bg-site-navy px-2 text-[8px] font-semibold text-white">
        <span className="size-1.5 rounded-[2px] bg-site-orange" />
        {title}
      </div>
      <div className={cn("relative min-h-0 flex-1", className)}>{children}</div>
    </div>
  );
}

const SHIFTS = [
  { name: "Driver A", on: true },
  { name: "Driver B", on: true },
  { name: "Driver C", on: false },
];
const BARS = [34, 48, 62, 54, 80];
const SENSORS = [
  { label: "Tyre", state: "Normal", icon: CircleGauge, className: "bg-[#e0f5ee] text-[#0f766a]" },
  { label: "Seats", state: "Counting", icon: Users, className: "bg-site-sky text-[#27609f]" },
  { label: "Temp", state: "Normal", icon: Thermometer, className: "bg-[#e0f5ee] text-[#0f766a]" },
];

/** Small drawn previews of each module. Sample content only, no figures. */
export function FeaturePreview({ feature }: { feature: FeatureKey }) {
  switch (feature) {
    case "live":
      return (
        <Frame title="Live Monitoring">
          <SampleMap className="absolute inset-0 size-full" />
        </Frame>
      );
    case "trips":
      return (
        <Frame title="Trips & Tracking">
          <SampleMap variant="trip" className="absolute inset-0 size-full" />
          <div className="absolute inset-x-1.5 bottom-1.5 flex items-center gap-1.5 rounded-md bg-white/95 px-1.5 py-1 shadow-sm">
            <Play className="size-2.5 fill-site-navy text-site-navy" />
            <span className="h-[3px] flex-1 rounded-full bg-[#dbe5f1]">
              <span className="block h-full w-2/5 rounded-full bg-[#2f6fe4]" />
            </span>
            <span className="text-[7.5px] font-semibold text-site-text">Playback</span>
          </div>
        </Frame>
      );
    case "safety":
      return (
        <Frame title="Safety & Alerts">
          <DriverCam className="absolute inset-0 size-full" />
          <span className="absolute top-1.5 right-1.5 flex items-center gap-1 rounded bg-[#d92d20] px-1.5 py-0.5 text-[7.5px] font-semibold text-white">
            <ShieldAlert className="size-2.5" />
            Drowsiness alert
          </span>
        </Frame>
      );
    case "workforce":
      return (
        <Frame title="Workforce" className="flex flex-col justify-evenly px-2">
          {SHIFTS.map((s) => (
            <div key={s.name} className="flex items-center gap-1.5 text-[9px] font-medium whitespace-nowrap">
              <span className="grid size-4 place-items-center rounded-full bg-site-sky text-site-navy-2">
                <UserRound className="size-2.5" />
              </span>
              {s.name}
              <span className={cn("ml-auto rounded px-1.5 py-0.5 text-[7.5px] font-semibold", s.on ? "bg-[#dcf3e6] text-[#1d6b45]" : "bg-[#e9edf4] text-site-text")}>{s.on ? "On shift" : "Off shift"}</span>
            </div>
          ))}
        </Frame>
      );
    case "reports":
      return (
        <Frame title="Reports" className="flex items-center gap-2 p-2">
          <div className="flex h-full flex-1 items-end gap-[6%] border-b border-l border-[#dfe6ef] px-1">
            {BARS.map((h) => (
              <span key={h} className="flex-1 rounded-t-[2px] bg-[#4b8bea]" style={{ height: `${h}%` }} />
            ))}
          </div>
          <svg viewBox="0 0 36 36" className="w-[36%] shrink-0 -rotate-90" fill="none" strokeWidth="6">
            <circle cx="18" cy="18" r="13" stroke="#4b8bea" />
            <circle cx="18" cy="18" r="13" stroke="var(--dv-site-orange)" strokeDasharray="28 100" pathLength={100} />
            <circle cx="18" cy="18" r="13" stroke="var(--dv-site-teal)" strokeDasharray="18 100" strokeDashoffset="-28" pathLength={100} />
          </svg>
        </Frame>
      );
    case "sensors":
      return (
        <Frame title="Sensors" className="grid grid-cols-3 gap-1.5 p-1.5">
          {SENSORS.map((s) => (
            <div key={s.label} className="flex min-w-0 flex-col items-center justify-center gap-1 rounded-md border border-[#e6ebf2] text-[8.5px] font-medium">
              <s.icon className="size-4 text-site-orange" strokeWidth={1.8} />
              {s.label}
              <span className={cn("rounded px-1 py-px text-[7px] font-semibold", s.className)}>{s.state}</span>
            </div>
          ))}
        </Frame>
      );
  }
}
