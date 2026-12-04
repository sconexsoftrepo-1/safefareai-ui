import { cn } from "@/lib/utils";

const ROUTE = "M62 189C84 177 92 162 118 158S148 147 160 137S196 130 214 122S236 93 262 87S306 72 344 63";
const VEHICLES = [
  { x: 118, y: 158 },
  { x: 198, y: 128 },
  { x: 262, y: 87 },
];

/** A drawn, illustrative map (no map tiles, no real positions) for the product previews. */
export function SampleMap({ className, variant = "live" }: { className?: string; variant?: "live" | "trip" }) {
  return (
    <svg viewBox="0 0 400 250" preserveAspectRatio="xMidYMid slice" className={cn("block", className)} aria-hidden>
      <rect width="400" height="250" fill="#eef4ee" />
      <path d="M0 0h150c-8 34-44 40-58 66S50 112 0 118Z" fill="#d9ecd8" />
      <path d="M250 250c6-36 44-46 62-70s40-34 88-36v106Z" fill="#dcefd9" />
      <path d="M300 0h100v62c-28 2-40-14-62-20s-34-20-38-42Z" fill="#e3f1df" />
      <path d="M292 250c10-22 42-24 58-38s26-22 50-24v62Z" fill="#b9def0" />
      <path d="M0 176c30-4 44 10 56 30s8 34 14 44H0Z" fill="#b9def0" opacity=".8" />
      <g fill="none" stroke="#fff" strokeLinecap="round">
        <path d="M-10 92C70 84 110 116 190 100S330 96 410 70" strokeWidth="5" />
        <path d="M92-10c6 60 40 92 36 150s30 80 34 120M236-10c-8 50 16 88 40 120s34 92 24 150" strokeWidth="4" />
        <path d="M-10 196C60 186 130 214 210 196s120-40 200-30M300-10c10 40 40 60 110 78M20-10C26 40 0 60-10 70" strokeWidth="2.5" />
        <path d="M150 60c40 10 60 60 110 74s90 8 150 40M40 140c50-8 90 40 150 34" strokeWidth="1.8" />
      </g>
      <path d="M-10 92C70 84 110 116 190 100S330 96 410 70" fill="none" stroke="#f3d9a4" strokeWidth="2" />
      <path d={ROUTE} fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" />
      <path d={ROUTE} fill="none" stroke="#2f6fe4" strokeWidth="4" strokeLinecap="round" />
      {variant === "trip" ? (
        <g stroke="#fff" strokeWidth="2.5">
          <circle cx="62" cy="189" r="7" fill="#2f7d55" />
          <circle cx="198" cy="127" r="5" fill="#2f6fe4" />
          <circle cx="344" cy="63" r="7" fill="var(--dv-site-orange)" />
        </g>
      ) : (
        VEHICLES.map((v) => (
          <g key={v.x} transform={`translate(${v.x} ${v.y})`}>
            <path d="M0 4C0 4-13-10-13-20a13 13 0 1 1 26 0C13-10 0 4 0 4Z" fill="#1fa35c" stroke="#fff" strokeWidth="2" />
            <path d="M-6-17v-3.2l1.6-4.2h8.8l1.6 4.2v3.2Zm1 1.6v1.6m10-1.6v1.6" fill="#fff" stroke="#fff" strokeLinejoin="round" />
          </g>
        ))
      )}
    </svg>
  );
}
