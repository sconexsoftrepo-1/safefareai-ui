import type { Metadata, Viewport } from "next";
import { LandingPage } from "@/components/landing/landing-page";

export const metadata: Metadata = {
  title: { absolute: "SafeFare AI | Intelligent Fleet Management" },
  description: "A unified platform to track, monitor and manage buses, cabs and mini buses with complete safety and visibility.",
};

export const viewport: Viewport = {
  themeColor: "#071f3b",
};

/** The public website. Static and session-free: sign-in is at /login, the app and its guards are under /drive-vision. */
export default function Home() {
  return <LandingPage />;
}
