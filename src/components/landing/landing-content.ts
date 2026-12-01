import {
  Activity,
  BusFront,
  CarTaxiFront,
  ChartColumn,
  Cpu,
  Radar,
  Route,
  ShieldAlert,
  Truck,
  UserRoundCog,
  UsersRound,
  Van,
  type LucideIcon,
} from "lucide-react";

/**
 * Everything on the public website that is expected to change. Rules for this file:
 * - No invented figures, customers, partners, reviews or contact details. Only approved, accurate content goes here.
 * - Nothing here may come from an authenticated API: the page is public.
 */

// ── Navigation ───────────────────────────────────────────────────────────────

export const SECTION_IDS = {
  tour: "product-tour",
  platform: "platform",
  features: "features",
  solutions: "solutions",
  resources: "resources",
  customers: "customers",
  contact: "contact",
} as const;

export const NAV_LINKS = [
  { label: "Platform", href: `#${SECTION_IDS.platform}` },
  { label: "Solutions", href: `#${SECTION_IDS.solutions}` },
  { label: "Features", href: `#${SECTION_IDS.features}` },
  { label: "Customers", href: `#${SECTION_IDS.customers}` },
  { label: "Resources", href: `#${SECTION_IDS.resources}` },
];

export const LOGIN_PATH = "/login";

// ── Product tour video ───────────────────────────────────────────────────────

/**
 * The product tour. There is no video yet, so `src` is null and the player says so instead of pretending to play.
 * To add it: put the file in /public (e.g. public/media/safefare-product-tour.mp4) and set
 * `src: "/media/safefare-product-tour.mp4"`. The poster is set in product-tour.tsx. Optional captions: a WebVTT path.
 */
export const PRODUCT_TOUR: { src: string | null; type: string; captions: string | null } = {
  src: null,
  type: "video/mp4",
  captions: null,
};

// ── Platform at a glance ─────────────────────────────────────────────────────

export interface PlatformMetric {
  label: string;
  /** A verified, publicly approved figure. Null until one exists; the capability is shown instead. */
  value: string | null;
  /** Shown while there is no approved figure: what the product does, never a number. */
  capability: string;
  icon: LucideIcon;
  tone: "green" | "violet" | "orange" | "teal";
}

export const PLATFORM_METRICS: PlatformMetric[] = [
  { label: "Vehicles Connected", value: null, capability: "Live status", icon: Truck, tone: "green" },
  { label: "Trips Monitored", value: null, capability: "Route history", icon: Route, tone: "violet" },
  { label: "Safety Events Detected", value: null, capability: "AI alerts", icon: ShieldAlert, tone: "orange" },
  { label: "IoT Sensors Integrated", value: null, capability: "Sensor data", icon: Cpu, tone: "teal" },
];

// ── Features ─────────────────────────────────────────────────────────────────

export type FeatureKey = "live" | "trips" | "safety" | "workforce" | "reports" | "sensors";

export const FEATURES: { key: FeatureKey; title: string; text: string; icon: LucideIcon }[] = [
  { key: "live", title: "Live Monitoring", text: "Track vehicle locations, status and route updates in real time.", icon: Radar },
  { key: "trips", title: "Trip Tracking & Playback", text: "View trip history, recorded routes, stops and playback.", icon: Route },
  { key: "safety", title: "Driver Safety & Alerts", text: "Monitor risky driving, drowsiness, mobile phone usage and safety events.", icon: ShieldAlert },
  { key: "workforce", title: "Driver & Workforce", text: "Manage drivers, shifts, assignments and workforce operations.", icon: UsersRound },
  { key: "reports", title: "Fleet Analytics & Reports", text: "Access trip, safety and operational reports with PDF export.", icon: ChartColumn },
  { key: "sensors", title: "IoT Sensor Monitoring", text: "Monitor available vehicle health and sensor information.", icon: Activity },
];

// ── Vehicle categories & fleet solutions ─────────────────────────────────────

export type VehicleKey = "bus" | "cab" | "van";

export const VEHICLES: { key: VehicleKey; label: string; alt: string; icon: LucideIcon; solution: string; text: string }[] = [
  {
    key: "bus",
    label: "Bus",
    alt: "White and blue intercity passenger bus with a yellow commercial registration plate",
    icon: BusFront,
    solution: "Bus Fleets",
    text: "Intercity, tourist and staff transportation with real-time tracking and safety insights.",
  },
  {
    key: "cab",
    label: "Cab",
    alt: "White taxi with a yellow roof sign and a yellow commercial registration plate",
    icon: CarTaxiFront,
    solution: "Cab Fleets",
    text: "Corporate, airport and city cabs with trip tracking and driver management.",
  },
  {
    key: "van",
    label: "Mini Bus & Van",
    alt: "White high-roof passenger mini bus with a yellow commercial registration plate",
    icon: Van,
    solution: "Mini Bus & Vans",
    text: "Employee, school and group transport with complete trip and safety monitoring.",
  },
];

// ── Benefits ─────────────────────────────────────────────────────────────────

export const BENEFITS: { title: string; text: string; icon: "owners" | "operations" | "drivers" }[] = [
  { title: "Fleet Owners", text: "Get complete visibility, improve safety and maintain better fleet control.", icon: "owners" },
  { title: "Operations Teams", text: "Respond to issues faster and keep trips and operations organized.", icon: "operations" },
  { title: "Drivers", text: "Follow clear journey and shift workflows and improve driving safety.", icon: "drivers" },
];

// ── Customers & partners ─────────────────────────────────────────────────────

/**
 * Placeholder categories, not customers. To publish an approved customer or partner, set `name` and (optionally) `logo`
 * (a file in /public, e.g. "/customers/acme.svg") on an entry. When every entry is approved, set SHOWCASE_NOTE to null.
 */
export const SHOWCASE: { category: string; icon: LucideIcon; name?: string; logo?: string }[] = [
  { category: "Bus Fleet Operators", icon: BusFront },
  { category: "Cab Fleet Operators", icon: CarTaxiFront },
  { category: "Staff Transportation", icon: UserRoundCog },
  { category: "Mini Bus Operators", icon: Van },
  { category: "Technology Partners", icon: Cpu },
];

export const SHOWCASE_NOTE: string | null = "Customer and partner showcases coming soon";

/**
 * Illustrative examples of product value, not testimonials. A real one replaces the text, sets `attribution` to the
 * approved name/role and `illustrative: false`, which removes the label.
 */
export const EXPERIENCES: { topic: string; quote: string; illustrative: boolean; attribution?: string }[] = [
  {
    topic: "Bus Fleet Operations",
    quote: "Having vehicle locations, trip progress and safety information in one place can help bus operations teams identify issues sooner.",
    illustrative: true,
  },
  {
    topic: "Cab Fleet Management",
    quote: "Bringing trip history, driver activity and alerts together can simplify everyday fleet coordination.",
    illustrative: true,
  },
  {
    topic: "Staff Transportation",
    quote: "Journey visibility and vehicle status can help operations teams coordinate transport and respond to delays.",
    illustrative: true,
  },
];

export const ILLUSTRATIVE_LABEL = "Illustrative sample experience — not a customer testimonial";
