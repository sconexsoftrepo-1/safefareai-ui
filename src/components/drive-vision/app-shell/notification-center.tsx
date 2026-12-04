"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, Check, CheckCheck, ChevronRight, Loader2, Undo2 } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { alertService } from "@/features/drive-vision/api/alert-service";
import { describeApiError } from "@/features/drive-vision/api/errors";
import type { NotificationDto } from "@/features/drive-vision/api/types";
import { useApiQuery } from "@/features/drive-vision/hooks/use-api-query";
import { usePolledQuery } from "@/features/drive-vision/hooks/use-polled-query";
import { formatLocalDateTime } from "@/features/drive-vision/utils/format";
import { cn } from "@/lib/utils";
import { ApiErrorState } from "../shared/api-states";
import { EmptyState, LoadingSkeleton } from "../shared/feedback";
import { SeverityBadge } from "../shared/severity-badge";
import { toast } from "../shared/toast-provider";
import { HEADER_ICON } from "./header-styles";
import { canPerform, reachableHref } from "@/features/drive-vision/access/access-policy";
import { useAccess } from "@/features/drive-vision/access/use-access";
import { SEVERITY_LABEL, SEVERITY_NAMES, criticalIncreased, type SeverityCounts } from "@/features/drive-vision/utils/severity";
import {
  criticalUnread,
  mergeNotifications,
  notificationAge,
  notificationHref,
  notificationSeverity,
  notificationSubtitle,
  notificationTime,
  notificationTitle,
  readNotificationPoll,
  severitySummary,
  type NotificationTab,
} from "./notifications-model";
import { canUseMaintenance, maintenanceTenant } from "@/features/drive-vision/access/maintenance-access";
import { maintenanceService } from "@/features/drive-vision/api/maintenance-service";
import { FeedNotes, MaintenanceList, MaintenanceReadNote } from "./maintenance-notifications";

const POLL_LIMIT = 20;
const PAGE_SIZE = 20;
/** Maintenance rows shown at the top of the All tab (the Maintenance tab has them all). */
const ALL_TAB_MAINTENANCE = 3;

/**
 * Header bell. GET /notifications/poll runs every 5 seconds while signed in (this component lives in the
 * authenticated shell) and feeds the badge (`unreadTotal`, never a sum of the tabs) and the AI Events and Alarms
 * tabs; those tabs hold unread items only. The All tab uses GET /notifications, which also has read items and the
 * types the poll has no tab for (a driver's dispatch and leave notices), de-duplicated by id and newest first.
 * Read-state changes re-poll at once; nothing is marked read just by being shown. Links follow the user's role and
 * are dropped when the user can't open the target; read-state buttons need the `notifications.markRead` action.
 * The Safe-Fare Admin receives no notifications, so the backend answers empty and the panel says so.
 * Maintenance (Safe-Fare Admin and Fleet Owner only): Python vehicle / tyre maintenance alerts, aggregated per tenant
 * on the server (/api/maintenance/notifications) and fetched only while the popover shows them. They have no read
 * state: never in the unread badge, no Mark read buttons, Mark all read doesn't apply to them.
 */
export function NotificationCenter() {
  const router = useRouter();
  const access = useAccess();
  const canMark = canPerform(access, "notifications.markRead");
  const alertsHref = reachableHref(access, "/drive-vision/alerts?kind=incidents");
  const [open, setOpen] = useState(false);
  const [chosenTab, setChosenTab] = useState<NotificationTab | null>(null);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState<number | "all" | null>(null);
  const maintenance = canUseMaintenance(access);
  const maintenanceScope = maintenanceTenant(access);

  const pollQ = usePolledQuery("notifications:poll", (signal) => alertService.pollNotifications(POLL_LIMIT, signal));
  const poll = useMemo(() => readNotificationPoll(pollQ.data), [pollQ.data]);
  const tab = chosenTab ?? (poll.ai.unread > 0 ? "AI_EVENT" : poll.alarm.unread > 0 ? "ALARM" : "ALL");
  const isMaintenance = tab === "MAINTENANCE";
  const fullList = tab === "ALL";
  const listQ = useApiQuery(open && fullList ? `notifications:list:${tab}:${unreadOnly}:${page}` : null, () =>
    alertService.listNotifications({ type: tab === "ALL" ? undefined : tab, unreadOnly: unreadOnly || undefined, pageNumber: page, pageSize: PAGE_SIZE })
  );
  // Only while the popover shows maintenance rows (its tab, or page 1 of All), for users with a tenant to read.
  const showMaintenanceOnAll = maintenance && tab === "ALL" && page === 1 && !unreadOnly;
  const maintenanceQ = useApiQuery(open && maintenance && maintenanceScope.ok && (isMaintenance || showMaintenanceOnAll) ? `notifications:maintenance:${maintenanceScope.tenantId}` : null, () => maintenanceService.notifications(maintenanceScope.ok ? maintenanceScope.tenantId : null));
  const maintenanceItems = maintenanceQ.data?.items ?? [];
  const unread = pollQ.data ? poll.unreadTotal : undefined;
  const critical = pollQ.data ? criticalUnread(poll) : null;
  const summary = severitySummary(poll, tab);

  // One toast when a successful poll reports more critical unread than the previous successful poll. Failed polls keep
  // the previous data object (no re-run); a fresh session or tenant switch (no data) starts again without a toast.
  const lastCritical = useRef<number | null>(null);
  const pollData = pollQ.data;
  useEffect(() => {
    if (!pollData) {
      lastCritical.current = null;
      return;
    }
    const next = criticalUnread(readNotificationPoll(pollData));
    if (criticalIncreased(lastCritical.current, next)) {
      const added = next! - lastCritical.current!;
      toast.error(added === 1 ? "New critical notification" : `${added} new critical notifications`, { description: `${next} critical unread. Open the bell to review.`, id: "critical-notifications" });
    }
    lastCritical.current = next;
  }, [pollData]);
  const tabUnread = tab === "AI_EVENT" ? poll.ai.unread : tab === "ALARM" ? poll.alarm.unread : isMaintenance ? 0 : poll.unreadTotal;
  const listItems = listQ.data?.items;
  const items = useMemo(() => (fullList ? mergeNotifications(listItems) : tab === "AI_EVENT" ? poll.ai.items : poll.alarm.items), [fullList, listItems, tab, poll]);
  const total = listQ.data?.total ?? 0;
  // One clock for every row's "3:51 PM · 2 min ago": the last poll's time, so ages move with each poll.
  const now = useMemo(() => (pollQ.updatedAt ? new Date(pollQ.updatedAt) : undefined), [pollQ.updatedAt]);

  function refresh() {
    pollQ.refetch();
    if (fullList) listQ.refetch();
  }

  function openMaintenance(href: string) {
    setOpen(false);
    router.push(href);
  }

  function chooseTab(next: NotificationTab) {
    setChosenTab(next);
    setUnreadOnly(false);
    setPage(1);
  }

  async function mark(n: NotificationDto, read: boolean) {
    if (!canMark || n.id === undefined || busy !== null) return false;
    setBusy(n.id);
    try {
      await alertService.markNotification(n.id, read);
      return true;
    } catch (err) {
      toast.error("Couldn't update the notification", { description: describeApiError(err) });
      return false;
    } finally {
      setBusy(null);
      refresh();
    }
  }

  async function markAll() {
    // Maintenance alerts have no read state: "Mark all read" must never reach the BFF from that tab.
    if (!canMark || busy !== null || isMaintenance) return;
    setBusy("all");
    try {
      await alertService.markAllRead(tab === "ALL" ? undefined : tab);
    } catch (err) {
      toast.error("Couldn't mark all as read", { description: describeApiError(err) });
    } finally {
      setBusy(null);
      refresh();
    }
  }

  async function openItem(n: NotificationDto) {
    const href = notificationHref(access, n);
    if (!href) return;
    if (!n.read && canMark && !(await mark(n, true))) return;
    setOpen(false);
    router.push(href);
  }

  const label = typeof unread === "number" ? `Notifications, ${unread} unread${critical ? `, ${critical} critical` : ""}` : "Notifications";
  const emptyText = tab === "AI_EVENT" ? "No unread AI events." : tab === "ALARM" ? "No unread alarms." : "You're all caught up.";
  const maintenancePages = Math.max(1, Math.ceil(maintenanceItems.length / PAGE_SIZE));
  const pager = "rounded-lg px-2 py-1 font-medium hover:bg-surface-muted hover:text-ink disabled:opacity-50";

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) {
          setChosenTab(null);
          setUnreadOnly(false);
          setPage(1);
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(HEADER_ICON, "relative", critical ? "text-danger ring-2 ring-danger/40" : undefined)}
          aria-label={label}
          title={pollQ.error ? `Notifications may be out of date: ${describeApiError(pollQ.error)}` : critical ? `${critical} critical unread` : undefined}
          data-testid="notification-bell"
          data-critical={critical ? "true" : "false"}
        >
          <Bell className="size-[17px]" />
          {typeof unread === "number" && unread > 0 ? (
            <span className={cn("absolute -top-0.5 -right-0.5 grid min-w-[18px] place-items-center rounded-full px-1 text-[10px] leading-[18px] font-semibold text-white tabular", critical ? "bg-danger" : "bg-brand")} aria-hidden data-testid="notification-badge">
              {unread > 99 ? "99+" : unread}
            </span>
          ) : null}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={14}
        collisionPadding={8}
        className="flex max-h-[min(620px,var(--radix-popover-content-available-height))] w-[min(452px,calc(100vw-1rem))] flex-col overflow-hidden p-0"
        data-testid="notification-panel"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 px-3.5 pt-2.5 pb-1.5">
          <p className="flex items-center gap-2 text-sm font-semibold text-ink">
            Notifications
            {typeof unread === "number" ? (
              <span className={cn("rounded-full px-2 py-px text-[11px] font-semibold tabular", unread > 0 ? "bg-brand-soft text-brand-deep" : "bg-surface-muted text-ink-muted")} data-testid="notification-unread-total">
                {unread.toLocaleString("en-IN")} unread
              </span>
            ) : null}
          </p>
          {canMark ? (
            <button type="button" onClick={markAll} disabled={busy !== null || tabUnread === 0 || isMaintenance} title={isMaintenance ? "Maintenance alerts have no read state" : undefined} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-ink-muted hover:bg-surface-muted hover:text-ink disabled:opacity-50" data-testid="notification-read-all">
              {busy === "all" ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <CheckCheck className="size-3.5" aria-hidden />} Mark all read
            </button>
          ) : null}
        </div>
        <div role="tablist" aria-label="Notification type" className="scrollbar-thin flex shrink-0 gap-1 overflow-x-auto border-b border-line px-2.5 pb-2">
          <TabButton label="AI Events" count={poll.ai.unread} critical={poll.ai.unreadBySeverity?.CRITICAL ?? 0} active={tab === "AI_EVENT"} onClick={() => chooseTab("AI_EVENT")} />
          <TabButton label="Alarms" count={poll.alarm.unread} critical={poll.alarm.unreadBySeverity?.CRITICAL ?? 0} active={tab === "ALARM"} onClick={() => chooseTab("ALARM")} />
          {maintenance ? <TabButton label="Maintenance" active={isMaintenance} onClick={() => chooseTab("MAINTENANCE")} /> : null}
          <TabButton label="All" active={tab === "ALL"} onClick={() => chooseTab("ALL")} />
        </div>
        {summary ? <SeveritySummary scope={summary.scope} counts={summary.counts} /> : null}
        {pollQ.stale ? (
          <p className="shrink-0 border-b border-line bg-warning-soft px-4 py-1.5 text-[11.5px] text-warning" role="status" data-testid="notification-stale">
            Couldn&apos;t refresh. Showing the last update{pollQ.updatedAt ? ` from ${formatLocalDateTime(new Date(pollQ.updatedAt))}` : ""}.
          </p>
        ) : null}
        {isMaintenance ? <MaintenanceReadNote /> : null}
        {(isMaintenance || showMaintenanceOnAll) && maintenanceQ.data ? <FeedNotes feed={maintenanceQ.data} /> : null}
        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain" role="tabpanel" data-testid="notification-list">
          {isMaintenance ? (
            !maintenanceScope.ok ? (
              <EmptyState icon={Bell} title="Select a tenant" description="Maintenance alerts belong to one organisation. Choose a tenant in the header to see them." className="py-8" />
            ) : maintenanceQ.error && !maintenanceQ.data ? (
              <ApiErrorState error={maintenanceQ.error} onRetry={maintenanceQ.refetch} compact title="Couldn't load maintenance alerts" />
            ) : !maintenanceQ.data ? (
              <LoadingSkeleton variant="list" rows={4} />
            ) : (
              <MaintenanceList items={maintenanceItems.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)} access={access} onOpen={openMaintenance} />
            )
          ) : (
            <>
              {showMaintenanceOnAll && maintenanceScope.ok && maintenanceItems.length > 0 ? (
                <section aria-label="Maintenance" className="border-b border-line" data-testid="all-tab-maintenance">
                  <p className="flex items-center justify-between px-4 pt-2.5 text-[11px] font-semibold tracking-wide text-ink-subtle uppercase">
                    Maintenance
                    <button type="button" onClick={() => chooseTab("MAINTENANCE")} className="rounded-lg px-1.5 py-0.5 text-[11px] font-medium tracking-normal text-ink-muted normal-case hover:bg-surface-muted hover:text-ink">
                      View all ({maintenanceItems.length})
                    </button>
                  </p>
                  <MaintenanceList items={maintenanceItems.slice(0, ALL_TAB_MAINTENANCE)} access={access} onOpen={openMaintenance} />
                </section>
              ) : showMaintenanceOnAll && maintenanceScope.ok && maintenanceQ.error ? (
                <p className="border-b border-line px-4 py-2 text-[11.5px] text-ink-muted" role="status" data-testid="all-tab-maintenance-error">
                  Maintenance alerts couldn&apos;t be loaded: {describeApiError(maintenanceQ.error)}
                </p>
              ) : null}
              {pollQ.error && !pollQ.data && !fullList ? (
                <ApiErrorState error={pollQ.error} onRetry={pollQ.refetch} compact />
              ) : fullList && listQ.error && !listQ.data ? (
                <ApiErrorState error={listQ.error} onRetry={listQ.refetch} compact />
              ) : !(fullList ? listQ.data : pollQ.data) ? (
                <LoadingSkeleton variant="list" rows={4} />
              ) : items.length === 0 ? (
                <EmptyState icon={Bell} title="No notifications" description={emptyText} className="py-8" />
              ) : (
                <ul className="divide-y divide-line/70">
                  {items.map((n, i) => (
                    <NotificationRow key={n.id ?? `i${i}`} n={n} now={now} href={notificationHref(access, n)} canMark={canMark} busy={busy} onOpen={() => void openItem(n)} onToggleRead={() => void mark(n, !n.read)} />
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-line px-1.5 py-1">
          {isMaintenance ? (
            <span className="flex items-center gap-1 px-1 text-xs text-ink-muted">
              <button type="button" onClick={() => setPage((p) => p - 1)} disabled={page <= 1} className={pager}>
                Previous
              </button>
              <span className="tabular">
                Page {page} of {maintenancePages}
              </span>
              <button type="button" onClick={() => setPage((p) => p + 1)} disabled={page >= maintenancePages} className={pager}>
                Next
              </button>
            </span>
          ) : fullList ? (
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <label className="flex items-center gap-1.5 px-2 text-xs text-ink-muted">
                <input
                  type="checkbox"
                  className="size-3.5 accent-[var(--dv-brand)]"
                  checked={unreadOnly}
                  onChange={(e) => {
                    setUnreadOnly(e.target.checked);
                    setPage(1);
                  }}
                />
                Unread only
              </label>
              <span className="flex items-center gap-1 text-xs text-ink-muted">
                <button type="button" onClick={() => setPage((p) => p - 1)} disabled={page <= 1} className={pager}>
                  Previous
                </button>
                <span className="tabular">Page {page}</span>
                <button type="button" onClick={() => setPage((p) => p + 1)} disabled={page * PAGE_SIZE >= total} className={pager}>
                  Next
                </button>
              </span>
            </span>
          ) : null}
          {alertsHref ? (
            <Link href={alertsHref} onClick={() => setOpen(false)} className="ml-auto flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[13px] font-semibold text-brand-deep hover:bg-brand-tint focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none" data-testid="notification-open-alerts">
              Open Alerts &amp; Events <ChevronRight className="size-4" aria-hidden />
            </Link>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function TabButton({ label, count, critical = 0, active, onClick }: { label: string; count?: number; critical?: number; active: boolean; onClick: () => void }) {
  return (
    <button type="button" role="tab" aria-selected={active} onClick={onClick} className={cn("inline-flex min-h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-medium whitespace-nowrap", active ? "bg-ink text-white" : "text-ink-muted hover:bg-surface-muted hover:text-ink")} data-tab={label}>
      {label}
      {count ? (
        <span
          className={cn("rounded-full px-1.5 text-[11px] font-semibold tabular", critical > 0 ? "bg-danger text-white" : active ? "bg-white/20 text-white" : "bg-brand-soft text-brand-deep")}
          data-testid="notification-tab-count"
          data-critical={critical > 0 ? "true" : "false"}
          title={critical > 0 ? `${critical} critical` : undefined}
        >
          {count > 999 ? "999+" : count}
          {critical > 0 ? <span className="sr-only">, {critical} critical</span> : null}
        </span>
      ) : null}
    </button>
  );
}

const SUMMARY_DOT: Record<keyof SeverityCounts, string> = { CRITICAL: "bg-danger", MODERATE: "bg-serious", GENERAL: "bg-info", NOTICE: "bg-ink-subtle" };

/** One quiet line under the tabs: unread per severity for the active tab (or all types), zero levels left out. */
function SeveritySummary({ scope, counts }: { scope: string; counts: SeverityCounts }) {
  return (
    <p className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-0.5 border-b border-line px-4 py-1.5 text-[11.5px] text-ink-muted" data-testid="notification-severity-summary">
      <span className="text-ink-subtle">{scope}:</span>
      {SEVERITY_NAMES.filter((k) => counts[k] > 0).map((k) => (
        <span key={k} className={cn("inline-flex items-center gap-1 tabular", k === "CRITICAL" && "font-semibold text-danger")} data-severity-count={k}>
          <span className={cn("size-1.5 rounded-full", SUMMARY_DOT[k])} aria-hidden />
          {counts[k].toLocaleString("en-IN")} {SEVERITY_LABEL[k]}
        </span>
      ))}
    </p>
  );
}

/**
 * One compact two-line row: unread dot · title (+ severity) · read toggle; then "vehicle · kind" with the event time
 * and age on the right. Built from `details`; `title` / `body` only when details are missing. Both lines share one
 * left edge (the dot has its own column). Unread: orange dot, stronger title, light tint.
 */
function NotificationRow({ n, now, href, canMark, busy, onOpen, onToggleRead }: { n: NotificationDto; now?: Date; href: string | null; canMark: boolean; busy: number | "all" | null; onOpen: () => void; onToggleRead: () => void }) {
  const title = notificationTitle(n);
  const subtitle = notificationSubtitle(n);
  const time = notificationTime(n, now);
  const age = notificationAge(n, now);
  const severity = notificationSeverity(n);
  const unread = !n.read;
  const content = (
    <>
      <span className="flex min-w-0 items-center gap-2">
        <span className={cn("min-w-0 flex-1 truncate text-[13px] leading-5 text-ink", unread ? "font-semibold" : "font-normal")} data-testid="notification-title">
          {title}
        </span>
        {severity ? <SeverityBadge severityName={severity.name} unknown="hide" /> : null}
      </span>
      <span className="mt-1 flex min-w-0 items-baseline gap-3 text-xs leading-[18px]">
        {subtitle ? (
          <span className="min-w-0 flex-1 truncate text-ink-muted" data-testid="notification-subtitle">
            {subtitle}
          </span>
        ) : null}
        {time || age ? (
          <span className="ml-auto shrink-0 text-[11.5px] whitespace-nowrap text-ink-subtle tabular" data-testid="notification-time">
            {time ? <time dateTime={time.iso}>{time.text}</time> : null}
            {time && age ? " · " : null}
            {age}
          </span>
        ) : null}
      </span>
      <span className="sr-only">{unread ? "Unread" : "Read"}</span>
    </>
  );
  const toggleLabel = unread ? "Mark as read" : "Mark as unread";
  return (
    <li className={cn("flex items-start gap-2 px-3 py-3 transition-colors focus-within:bg-surface-muted", unread ? "bg-brand-tint/30 hover:bg-brand-tint/60" : "bg-popover hover:bg-surface-muted")} data-notification={n.id} data-unread={unread ? "true" : "false"}>
      <span className="flex h-5 w-2 shrink-0 items-center" aria-hidden>
        {unread ? <span className={cn("size-2 rounded-full", severity?.name === "CRITICAL" ? "bg-danger" : "bg-brand")} data-testid="notification-unread-dot" /> : null}
      </span>
      {/* Without a reachable destination the item is plain text, not a dead button. */}
      {href ? (
        <button type="button" onClick={onOpen} disabled={busy !== null} className="min-w-0 flex-1 rounded text-left focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-2 focus-visible:outline-none">
          {content}
        </button>
      ) : (
        <div className="min-w-0 flex-1">{content}</div>
      )}
      {canMark ? (
        <button
          type="button"
          onClick={onToggleRead}
          disabled={busy !== null || n.id === undefined}
          className="-my-0.5 grid size-6 shrink-0 place-items-center rounded-md text-ink-subtle hover:bg-surface hover:text-ink focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none disabled:opacity-50"
          aria-label={toggleLabel}
          title={toggleLabel}
          data-testid="notification-toggle-read"
        >
          {busy === n.id ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : unread ? <Check className="size-3.5" aria-hidden /> : <Undo2 className="size-3.5" aria-hidden />}
        </button>
      ) : null}
    </li>
  );
}
