"use client";

import { useState } from "react";
import { Flag, Loader2, MapPinned } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { alertService } from "@/features/drive-vision/api/alert-service";
import { driverAppService } from "@/features/drive-vision/api/driver-app-service";
import type { DispatchDto, NotificationDto } from "@/features/drive-vision/api/types";
import { usePolledQuery } from "@/features/drive-vision/hooks/use-polled-query";
import { formatDateTime } from "@/features/drive-vision/utils/format";
import { dispatchNotificationsFor, notificationSignature } from "./journey-model";

/** Dispatch notifications are polled every 15 s while a dispatch is active (contract: 10–30 s). */
export const DISPATCH_NOTIFICATION_POLL_MS = 15_000;
/** The active dispatch itself is re-read every 30 s as a fallback, and at once when a new notification arrives. */
export const ACTIVE_DISPATCH_POLL_MS = 30_000;

export interface ActiveDispatchWatch {
  /** The latest server copy of the active dispatch (undefined until the first read). */
  dispatch: DispatchDto | undefined;
  /** Unread DISPATCH notifications about the active dispatch. */
  notifications: NotificationDto[];
  refetch: () => void;
}

/**
 * Watches the driver's active (IN_PROGRESS) dispatch for a GPS-detected arrival. Polls only while a dispatch is active
 * (`activeId` non-null): GET /notifications?type=DISPATCH&unreadOnly=true and GET /driver/dispatches/{id}. The pollers
 * never overlap, pause while the tab is hidden, and stop when the dispatch is no longer active or the session ends.
 * No arrival is detected here: the backend's arrivalStatus is the only source.
 */
export function useActiveDispatchWatch(activeId: number | null, version: number): ActiveDispatchWatch {
  const notifQ = usePolledQuery(activeId !== null ? `me:dispatch-notifications:${activeId}` : null, (signal) => alertService.unreadDispatchNotifications(20, signal), { intervalMs: DISPATCH_NOTIFICATION_POLL_MS });
  const notifications = dispatchNotificationsFor(notifQ.data?.items, activeId);
  const signature = notificationSignature(notifications);
  // A new arrival notification changes the key, so the dispatch is read again immediately.
  const polled = usePolledQuery(activeId !== null ? `me:active-dispatch:${activeId}:${signature}:${version}` : null, () => driverAppService.dispatch(activeId!), { intervalMs: ACTIVE_DISPATCH_POLL_MS });
  return {
    dispatch: polled.data,
    notifications,
    refetch: () => {
      polled.refetch();
      notifQ.refetch();
    },
  };
}

/** Marks the given notifications read after the driver answered (best effort; never answers the dispatch). */
export async function acknowledgeNotifications(list: readonly NotificationDto[]) {
  await Promise.allSettled(list.filter((n) => typeof n.id === "number" && !n.read).map((n) => alertService.markNotification(n.id as number, true)));
}

/**
 * "You have reached the destination" — shown only for an IN_PROGRESS dispatch whose arrivalStatus is DETECTED.
 * Complete Trip calls POST …/complete; Not Yet calls POST …/arrival/not-yet. Closing it answers nothing.
 */
export function ArrivalDialog({
  dispatch,
  open,
  onDismiss,
  onAnswer,
  completeDisabled,
  notYetDisabled,
  disabledReason,
}: {
  dispatch: DispatchDto | null;
  open: boolean;
  onDismiss: () => void;
  onAnswer: (answer: "complete" | "not-yet") => Promise<void>;
  completeDisabled: boolean;
  notYetDisabled: boolean;
  disabledReason: string | null;
}) {
  const [busy, setBusy] = useState<"complete" | "not-yet" | null>(null);
  const answer = async (a: "complete" | "not-yet") => {
    setBusy(a);
    try {
      await onAnswer(a);
    } catch {
      // The caller reports the error; the dialog stays open so the driver can retry.
    } finally {
      setBusy(null);
    }
  };
  return (
    <Dialog open={open && dispatch !== null} onOpenChange={(o) => !o && busy === null && onDismiss()}>
      <DialogContent className="sm:max-w-md" showCloseButton={busy === null}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MapPinned className="size-5 text-brand" aria-hidden /> You have reached the destination
          </DialogTitle>
          <DialogDescription>
            {dispatch?.title ?? `Trip ${dispatch?.id ?? ""}`}
            {dispatch?.destination ? ` · ${dispatch.destination}` : ""}
            {dispatch?.arrivalDetectedAt ? ` · detected ${formatDateTime(dispatch.arrivalDetectedAt)}` : ""}. Complete the trip, or choose Not yet if you are not done. You will be asked again only after the vehicle leaves the destination and arrives again.
          </DialogDescription>
        </DialogHeader>
        {disabledReason ? <p className="text-xs text-ink-muted">{disabledReason}</p> : null}
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={() => void answer("not-yet")} disabled={busy !== null || notYetDisabled}>
            {busy === "not-yet" ? <Loader2 className="animate-spin" /> : null} Not yet
          </Button>
          <Button onClick={() => void answer("complete")} disabled={busy !== null || completeDisabled}>
            {busy === "complete" ? <Loader2 className="animate-spin" /> : <Flag />} Complete trip
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
