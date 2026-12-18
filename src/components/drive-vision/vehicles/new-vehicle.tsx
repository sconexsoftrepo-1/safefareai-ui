"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { SCREEN_ROUTES } from "@/features/drive-vision/access/access-policy";
import { LoadingSkeleton } from "../shared/feedback";

/** /devices/new: the "Add vehicle" form lives on the Devices & Assets page; open it there. */
export function NewVehicle() {
  const router = useRouter();
  useEffect(() => {
    router.replace(`${SCREEN_ROUTES.vehicles}?add=1`);
  }, [router]);
  return <LoadingSkeleton variant="list" rows={4} />;
}
