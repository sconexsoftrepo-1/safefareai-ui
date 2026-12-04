import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Cog, Quote, UsersRound } from "lucide-react";
import heroScene from "@/assets/landing/hero-scene.webp";
import busImage from "@/assets/landing/bus-fleet.webp";
import cabImage from "@/assets/landing/cab-fleet.webp";
import vanImage from "@/assets/landing/mini-bus-van.webp";
import busCutout from "@/assets/landing/vehicle-bus.webp";
import cabCutout from "@/assets/landing/vehicle-cab.webp";
import vanCutout from "@/assets/landing/vehicle-van.webp";
import duskHighway from "@/assets/landing/dusk-highway.webp";
import { cn } from "@/lib/utils";
import { DemoForm } from "./demo-form";
import { FeaturePreview } from "./feature-previews";
import {
  BENEFITS,
  EXPERIENCES,
  FEATURES,
  ILLUSTRATIVE_LABEL,
  LOGIN_PATH,
  NAV_LINKS,
  PLATFORM_METRICS,
  SECTION_IDS,
  SHOWCASE,
  SHOWCASE_NOTE,
  VEHICLES,
  type PlatformMetric,
  type VehicleKey,
} from "./landing-content";
import { MetricValue } from "./metric-value";
import { ProductPreview } from "./product-preview";
import { HeroActions, TourBar } from "./product-tour";
import { RevealObserver } from "./reveal-observer";
import { SiteHeader } from "./site-header";
import { Container, Rule, SectionHeading, SiteLogo, arrowOnHover, outlineOnNavyButton, primaryButton } from "./site-ui";
import { VehicleMotion } from "./vehicle-motion";
import "./landing-motion.css";

const VEHICLE_IMAGES = { bus: busImage, cab: cabImage, van: vanImage };
const CARD = "rounded-2xl border border-[#e6ebf2] bg-white shadow-[0_6px_20px_-14px_rgb(7_31_59/0.22)]";
const CARD_HOVER =
  "group transition-[translate,border-color,box-shadow] duration-[250ms] hover:border-[#c8d6e8] hover:shadow-[0_18px_34px_-18px_rgb(7_31_59/0.42)] motion-safe:hover:-translate-y-1.5";
/** Makes the one link in a card cover the whole card, with a visible keyboard focus ring. */
const CARD_LINK = "after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-[3px] focus-visible:after:ring-site-orange/50 focus-visible:after:ring-inset";
/** In-page target of a vehicle category: its fleet solution card. */
const solutionId = (key: VehicleKey) => `fleet-${key}`;

// ── Hero ─────────────────────────────────────────────────────────────────────

/** Where each vehicle and its label sit on the wide scene, as shares of the scene's width / height. */
const SCENE: Record<VehicleKey, { image: typeof busCutout; left: string; top: string; width: string; labelLeft: string }> = {
  bus: { image: busCutout, left: "13.281%", top: "19.38%", width: "26.172%", labelLeft: "27.4%" },
  cab: { image: cabCutout, left: "44.531%", top: "37.984%", width: "17.578%", labelLeft: "53.4%" },
  van: { image: vanCutout, left: "62.891%", top: "23.643%", width: "22.949%", labelLeft: "77.2%" },
};

function VehicleLabel({ vehicle, className, style }: { vehicle: (typeof VEHICLES)[number]; className?: string; style?: React.CSSProperties }) {
  return (
    <span
      style={style}
      className={cn(
        "inline-flex items-center gap-2 rounded-full px-4 py-2 text-[13px] font-bold whitespace-nowrap text-site-navy uppercase shadow-[0_6px_16px_-8px_rgb(7_31_59/0.45)] lg:px-5 lg:py-2.5 lg:text-[15px]",
        vehicle.key === "cab" ? "bg-[#fde3c4]" : "bg-[#dfebfc]",
        className
      )}
    >
      <vehicle.icon className="size-[18px] lg:size-5" strokeWidth={2} aria-hidden />
      {vehicle.label}
    </span>
  );
}

function VehicleShowcase() {
  return (
    <>
      {/* Tablet and up: the empty scene with each vehicle on it as its own cutout. */}
      <div className="relative -mt-[4.2vw] hidden md:block">
        <div className="[mask-image:linear-gradient(to_bottom,transparent_0,#000_20%)]">
          <Image src={heroScene} alt="" preload sizes="100vw" className="h-auto w-full" />
        </div>
        <div className="absolute inset-x-0 bottom-0 h-[16%] bg-linear-to-b from-transparent to-site-bg" aria-hidden />
        {VEHICLES.map((v) => {
          const { image, left, top, width, labelLeft } = SCENE[v.key];
          return (
            <div key={v.key}>
              <VehicleMotion kind={v.key} href={`#${solutionId(v.key)}`} label={`${v.alt}. See ${v.solution}`} style={{ left, top, width }}>
                <Image src={image} alt="" preload sizes={`${parseFloat(width)}vw`} className="h-auto w-full" />
              </VehicleMotion>
              <VehicleLabel vehicle={v} className="pointer-events-none absolute top-[85%] -translate-1/2" style={{ left: labelLeft }} />
            </div>
          );
        })}
      </div>
      {/* Phones: the three categories as separate pictures. */}
      <ul className="grid grid-cols-2 gap-3 px-4 pt-8 pb-20 md:hidden" aria-label="Supported vehicle categories">
        {VEHICLES.map((v) => (
          <li key={v.key} className={cn(v.key === "bus" && "col-span-2")}>
            <a
              href={`#${solutionId(v.key)}`}
              className="block overflow-hidden rounded-xl bg-white transition-[scale] duration-200 focus-visible:ring-[3px] focus-visible:ring-white/70 focus-visible:outline-none motion-safe:active:scale-[0.98]"
            >
              <Image src={VEHICLE_IMAGES[v.key]} alt={v.alt} sizes={v.key === "bus" ? "100vw" : "50vw"} className="aspect-[1.6] w-full object-cover" />
              <span className="flex items-center justify-center gap-1.5 px-1 py-2 text-[12px] font-bold whitespace-nowrap text-site-navy uppercase">
                <v.icon className="size-4 text-site-orange" strokeWidth={2} aria-hidden />
                {v.label}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}

function Hero() {
  return (
    <section id={SECTION_IDS.tour} aria-labelledby="hero-title" className="relative overflow-hidden bg-[linear-gradient(180deg,#071f3b_0%,#0a294c_45%,#133f70_68%,#2b6095_100%)] text-white">
      <Container className="relative z-10 grid items-center gap-9 pt-9 pb-2 lg:grid-cols-[minmax(0,0.76fr)_minmax(0,1fr)] lg:gap-8 lg:pt-7 xl:gap-14">
        <div className="site-enter">
          <p className="flex items-center gap-3 text-[12.5px] font-bold tracking-[0.02em] sm:text-sm xl:text-[15px]">
            INTELLIGENT FLEET MANAGEMENT
            <span className="h-[2.5px] w-9 rounded-full bg-site-orange" aria-hidden />
          </p>
          <h1 id="hero-title" className="mt-3 text-[40px] leading-[1.06] font-bold tracking-[-0.035em] sm:text-[52px] lg:text-[42px] xl:text-[56px]">
            Every vehicle.
            <br />
            Every journey.
            <br />
            <span className="text-site-orange">Under control.</span>
          </h1>
          <p className="mt-4 max-w-[28rem] text-base leading-relaxed text-white/90 xl:text-[19px]">
            A unified platform to track, monitor and manage buses, cabs and mini buses with complete safety and visibility.
          </p>
          <HeroActions />
        </div>

        {/* The screen: dark bezel with a thin light edge, as in the reference. */}
        <div className="site-enter site-enter-late group min-w-0">
          <div className="rounded-[18px] border-2 border-[#c9d8ea]/80 bg-[#050f1f] p-2 shadow-[0_0_0_1px_rgb(255_255_255/0.06),0_28px_60px_-24px_rgb(0_0_0/0.8)] transition-[translate,box-shadow,border-color] duration-300 group-hover:border-[#dfe9f5] group-hover:shadow-[0_0_0_1px_rgb(255_255_255/0.1),0_38px_70px_-24px_rgb(0_0_0/0.9)] motion-safe:group-hover:-translate-y-1 sm:rounded-[22px] sm:p-3">
            <ProductPreview className="aspect-[1.5] rounded-[10px] sm:aspect-[2.02] sm:rounded-xl" />
            <TourBar />
          </div>
          <div className="mx-auto h-1.5 w-[22%] rounded-b-lg bg-[#c9d8ea]/60" aria-hidden />
        </div>
      </Container>
      <VehicleShowcase />
    </section>
  );
}

// ── Platform at a glance ─────────────────────────────────────────────────────

const TONES: Record<PlatformMetric["tone"], string> = {
  green: "bg-[#2fae6b]",
  violet: "bg-[#8464e8]",
  orange: "bg-site-orange",
  teal: "bg-site-teal",
};

function MetricsStrip() {
  return (
    <section id={SECTION_IDS.platform} aria-labelledby="platform-title" className="relative z-10 -mt-10 md:mt-0">
      <div className="mx-auto w-full max-w-[1440px] px-3 sm:px-6 xl:px-10">
        <div data-reveal="" className="grid items-center gap-5 rounded-2xl border border-white bg-linear-to-r from-[#f3f7fc] to-white p-5 shadow-[0_16px_40px_-22px_rgb(7_31_59/0.35)] lg:grid-cols-[auto_minmax(0,1fr)] lg:gap-7 lg:px-9">
          <div className="lg:border-r lg:border-[#c4cfdd] lg:pr-9">
            <h2 id="platform-title" className="text-[24px] leading-[1.12] font-bold tracking-[-0.025em] text-site-navy xl:text-[29px]">
              Platform <br className="hidden lg:block" />
              at a glance
            </h2>
            <Rule className="mt-3" />
          </div>
          <dl className="grid grid-cols-2 gap-3 xl:grid-cols-4 xl:gap-5">
            {PLATFORM_METRICS.map((m) => (
              <div key={m.label} className="flex min-w-0 flex-col rounded-xl bg-white p-3.5 shadow-[0_4px_16px_-10px_rgb(7_31_59/0.25)] sm:px-5 sm:py-4">
                <dt className="order-2 mt-2.5 text-[13px] leading-snug font-medium text-site-text sm:text-[15px] xl:text-[14.5px]">{m.label}</dt>
                <dd className="order-1 flex flex-col items-start gap-2 text-base font-bold tracking-[-0.02em] text-site-navy min-[420px]:flex-row min-[420px]:items-center min-[420px]:gap-3 sm:text-xl xl:text-[19px]">
                  <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg text-white", TONES[m.tone])}>
                    <m.icon className="size-5" strokeWidth={1.9} aria-hidden />
                  </span>
                  {m.value ? <MetricValue value={m.value} /> : m.capability}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}

// ── Features, solutions, benefits ────────────────────────────────────────────

/** The one action on a feature / solution card. The product screens are private, so the public destination is the demo form. */
function DemoLink({ children, subject }: { children: React.ReactNode; subject: string }) {
  return (
    <a href={`#${SECTION_IDS.contact}`} className={cn(CARD_LINK, "mt-2 inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#c2410c]")}>
      {children}
      <span className="sr-only">: {subject}</span>
      <ArrowRight className={cn(arrowOnHover, "size-3.5")} aria-hidden />
    </a>
  );
}

function Features() {
  return (
    <section id={SECTION_IDS.features} aria-labelledby="features-title" className="py-12 lg:py-14">
      <Container>
        <SectionHeading id="features-title" title="Everything your fleet needs in one view" />
        <ul data-reveal-group="" className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3 xl:gap-5">
          {FEATURES.map((f) => (
            <li key={f.key} className={cn(CARD, CARD_HOVER, "relative flex items-center gap-4 p-4")}>
              <div className="h-[106px] w-[44%] max-w-[190px] shrink-0">
                <FeaturePreview feature={f.key} />
              </div>
              <div className="min-w-0">
                <f.icon className="size-[18px] origin-left text-site-orange transition-[scale] duration-[250ms] motion-safe:group-hover:scale-[1.22]" strokeWidth={2.1} aria-hidden />
                <h3 className="mt-1.5 text-[16.5px] leading-tight font-bold tracking-[-0.015em] text-site-navy">{f.title}</h3>
                <p className="mt-1.5 text-[13.5px] leading-snug text-site-text">{f.text}</p>
                <DemoLink subject={f.title}>See it in a demo</DemoLink>
              </div>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}

function Solutions() {
  return (
    <section id={SECTION_IDS.solutions} aria-labelledby="solutions-title" className="border-t border-[#e6ebf2] bg-white py-12 lg:py-14">
      <Container>
        <SectionHeading id="solutions-title" title="Built for your kind of fleet" text="One platform for buses, cabs, mini buses and vans." />
        <ul data-reveal-group="" className="mt-7 grid gap-5 md:grid-cols-3">
          {VEHICLES.map((v) => (
            <li key={v.key} id={solutionId(v.key)} className={cn(CARD, CARD_HOVER, "relative overflow-hidden hover:border-site-orange/55")}>
              <div className="aspect-[1.65] overflow-hidden">
                <Image src={VEHICLE_IMAGES[v.key]} alt={v.alt} sizes="(min-width: 768px) 33vw, 100vw" className="size-full object-cover transition-[scale] duration-500 ease-dv motion-safe:group-hover:scale-105" />
              </div>
              <div className="flex gap-3.5 p-5 md:max-lg:flex-col">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-site-sky text-site-navy-2">
                  <v.icon className="size-[22px]" strokeWidth={1.9} aria-hidden />
                </span>
                <div>
                  <h3 className="text-lg font-bold tracking-[-0.015em] text-site-navy">{v.solution}</h3>
                  <p className="mt-1 text-[14.5px] leading-relaxed text-site-text">{v.text}</p>
                  <DemoLink subject={v.solution}>Request a demo</DemoLink>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}

function SteeringWheel({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M2.8 10.5C6 8.6 9 8 12 8s6 .6 9.2 2.5M9.5 21.2c0-4-1.5-6.7-6.8-7.2M14.5 21.2c0-4 1.5-6.7 6.8-7.2" />
      <circle cx="12" cy="12.5" r="2.2" />
    </svg>
  );
}

const BENEFIT_ICONS = { owners: UsersRound, operations: Cog, drivers: SteeringWheel };

function Benefits() {
  return (
    <section id={SECTION_IDS.resources} aria-labelledby="benefits-title" className="bg-[#fdf1ec] py-10">
      <Container className="grid gap-7 lg:grid-cols-[auto_minmax(0,1fr)] lg:items-center lg:gap-12">
        <div>
          <h2 id="benefits-title" className="text-[26px] leading-[1.12] font-bold tracking-[-0.025em] text-site-navy xl:text-[31px]">
            How SafeFare <br className="hidden lg:block" />
            helps
          </h2>
          <Rule className="mt-3" />
        </div>
        <ul data-reveal-group="" className="grid gap-6 md:grid-cols-3 md:gap-0 md:divide-x md:divide-[#d9cfd0]">
          {BENEFITS.map((b) => {
            const Icon = BENEFIT_ICONS[b.icon];
            return (
              <li key={b.title} className="flex gap-4 md:px-5 md:first:pl-0 md:last:pr-0 xl:px-7">
                <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-[#fde0d3] text-site-orange xl:size-14">
                  <Icon className="size-7 xl:size-8" strokeWidth={1.7} />
                </span>
                <div>
                  <h3 className="text-[17px] font-bold tracking-[-0.015em] text-site-navy">{b.title}</h3>
                  <p className="mt-1 text-[14px] leading-relaxed text-[#54647a]">{b.text}</p>
                </div>
              </li>
            );
          })}
        </ul>
      </Container>
    </section>
  );
}

// ── Customers & partners ─────────────────────────────────────────────────────

function Customers() {
  return (
    <section id={SECTION_IDS.customers} aria-labelledby="customers-title" className="bg-white py-12 lg:py-14">
      <Container>
        <div className="text-center">
          <h2 id="customers-title" className="flex items-center justify-center gap-5 text-[26px] leading-tight font-bold tracking-[-0.025em] text-site-navy sm:text-[30px] xl:text-[33px]">
            <Rule className="hidden w-14 md:block" />
            Trusted By Our Customers &amp; Partners
            <Rule className="hidden w-14 md:block" />
          </h2>
          <p className="mx-auto mt-2.5 max-w-2xl text-[15px] text-site-text sm:text-base">Building a connected ecosystem for safer and more efficient fleet operations.</p>
        </div>
        <ul data-reveal-group="" className="mt-7 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
          {SHOWCASE.map((s) => (
            <li
              key={s.category}
              className={cn(CARD, "flex min-h-[84px] items-center justify-center gap-3 px-3 py-4 sm:last:col-span-2 lg:last:col-span-1", !s.name && "border-dashed border-[#cdd8e6] shadow-none")}
            >
              {s.logo ? (
                <Image src={s.logo} alt="" width={120} height={40} className="h-9 w-auto object-contain" />
              ) : (
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-site-sky text-site-navy-2">
                  <s.icon className="size-5" strokeWidth={1.8} aria-hidden />
                </span>
              )}
              <span className="text-[15px] leading-tight font-semibold text-site-navy">
                {s.name ?? s.category}
                {s.name ? <span className="mt-0.5 block text-[13px] font-normal text-site-text">{s.category}</span> : null}
              </span>
            </li>
          ))}
        </ul>
        {SHOWCASE_NOTE ? <p className="mt-4 text-center text-[13px] text-site-text">{SHOWCASE_NOTE}</p> : null}

        <h2 className="mt-12 text-center text-[24px] font-bold tracking-[-0.025em] text-site-navy sm:text-[28px]">What Our Customers Say</h2>
        <ul data-reveal-group="" className="mt-6 grid gap-5 lg:grid-cols-3">
          {EXPERIENCES.map((x) => (
            <li key={x.topic} className={cn(CARD, CARD_HOVER, "flex flex-col p-6")}>
              <div className="flex items-center gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[#fde9e0] text-site-orange">
                  <Quote className="size-[18px]" aria-hidden />
                </span>
                <h3 className="text-[16.5px] font-bold tracking-[-0.015em] text-site-navy">{x.topic}</h3>
              </div>
              <p className="mt-4 flex-1 text-[15px] leading-relaxed text-[#3d4f67]">&ldquo;{x.quote}&rdquo;</p>
              {x.attribution ? <p className="mt-4 text-sm font-semibold text-site-navy">{x.attribution}</p> : null}
              {x.illustrative ? <p className="mt-5 border-t border-[#e6ebf2] pt-3 text-[12.5px] font-medium text-site-text">{ILLUSTRATIVE_LABEL}</p> : null}
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}

// ── Contact ──────────────────────────────────────────────────────────────────

function Contact() {
  return (
    <section id={SECTION_IDS.contact} aria-labelledby="contact-title" className="bg-white px-3 pb-10 sm:px-6 xl:px-7">
      <div data-reveal="" className="relative isolate mx-auto max-w-[1440px] overflow-hidden rounded-[22px] bg-site-navy text-white">
        <div className="absolute inset-0 -z-10 lg:right-[30%]" aria-hidden>
          <Image src={duskHighway} alt="" sizes="(min-width: 1024px) 70vw, 100vw" className="size-full object-cover object-bottom" />
          <div className="absolute inset-0 bg-[linear-gradient(180deg,rgb(7_31_59/0.88)_0%,rgb(7_31_59/0.5)_50%,rgb(7_31_59/0.05)_100%)]" />
          <div className="absolute inset-0 bg-[linear-gradient(90deg,var(--dv-site-navy)_0%,transparent_30%,transparent_60%,var(--dv-site-navy)_100%)]" />
        </div>
        <div className="grid gap-9 p-5 pt-8 sm:p-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,500px)] lg:gap-12 lg:p-12 xl:p-14">
          <div className="lg:pb-28">
            <h2 id="contact-title" className="text-[28px] leading-tight font-bold tracking-[-0.03em] sm:text-[36px] xl:text-[42px]">
              Take control of your fleet with SafeFare AI
            </h2>
            <p className="mt-3 max-w-xl text-base text-white/90 xl:text-lg">Book a personalized demo and see how SafeFare AI can work for your fleet.</p>
            <div className="mt-6 flex flex-col gap-3 min-[420px]:flex-row sm:gap-4">
              <a href="#demo-form" className={cn(outlineOnNavyButton, "bg-site-navy/40")}>
                Contact Us
              </a>
              <a href="#demo-form" className={primaryButton}>
                Request a Demo
              </a>
            </div>
          </div>
          <DemoForm />
        </div>
      </div>
    </section>
  );
}

// ── Footer ───────────────────────────────────────────────────────────────────

const FOOTER_GROUPS = [
  { title: "Platform", links: NAV_LINKS.filter((l) => l.label !== "Solutions") },
  { title: "Fleet solutions", links: VEHICLES.map((v) => ({ label: v.solution, href: `#${SECTION_IDS.solutions}` })) },
];

const FOOTER_LINK = "inline-block rounded py-0.5 text-[14.5px] text-white/75 transition-colors hover:text-white focus-visible:ring-[3px] focus-visible:ring-white/45 focus-visible:outline-none";

function Footer() {
  return (
    <footer className="bg-site-navy text-white">
      <Container className="grid grid-cols-2 gap-9 py-11 lg:grid-cols-[1.6fr_1fr_1fr_1fr]">
        <SiteLogo className="col-span-2 self-start lg:col-span-1" />
        {FOOTER_GROUPS.map((g) => (
          <nav key={g.title} aria-label={g.title}>
            <h2 className="text-[15px] font-semibold">{g.title}</h2>
            <ul className="mt-3 space-y-1.5">
              {g.links.map((l) => (
                <li key={l.label}>
                  <a href={l.href} className={FOOTER_LINK}>
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        ))}
        <nav aria-label="Get started">
          <h2 className="text-[15px] font-semibold">Get started</h2>
          <ul className="mt-3 space-y-1.5">
            <li>
              <a href={`#${SECTION_IDS.contact}`} className={FOOTER_LINK}>
                Contact
              </a>
            </li>
            <li>
              <Link href={LOGIN_PATH} prefetch={false} className={FOOTER_LINK}>
                Sign in
              </Link>
            </li>
          </ul>
        </nav>
      </Container>
      <div className="border-t border-white/10">
        <Container className="py-5 text-[13.5px] text-white/65">© 2026 SafeFare AI. All rights reserved.</Container>
      </div>
    </footer>
  );
}

export function LandingPage() {
  return (
    <div id="top" className="site-root min-h-dvh overflow-x-clip bg-site-bg text-site-navy">
      <a href="#main" className="sr-only rounded-lg bg-white px-4 py-2 text-sm font-semibold text-site-navy focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50">
        Skip to content
      </a>
      <SiteHeader />
      <main id="main">
        <Hero />
        <MetricsStrip />
        <Features />
        <Solutions />
        <Benefits />
        <Customers />
        <Contact />
      </main>
      <Footer />
      <RevealObserver />
    </div>
  );
}
