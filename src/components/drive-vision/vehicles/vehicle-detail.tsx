"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowLeft, ArrowLeftRight, MapPin, MapPinOff, Pencil, SearchX, Trash2, Truck, UserRound, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fleetService } from "@/features/drive-vision/api/fleet-service";
import { isApiError } from "@/features/drive-vision/api/errors";
import { useApiQuery } from "@/features/drive-vision/hooks/use-api-query";
import { dayRangeLabel, dayRangeQuery, type DayRangeValue } from "@/features/drive-vision/utils/time";
import { SCREEN_ROUTES, reachableHref } from "@/features/drive-vision/access/access-policy";
import { formatDate, formatDateTime, formatNumber, formatRelative } from "@/features/drive-vision/utils/format";
import { PageHeader } from "../shared/page-header";
import { Panel, PanelHeader } from "../shared/panel";
import { EmptyState, LoadingSkeleton } from "../shared/feedback";
import { DetailRow } from "../shared/slide-over-panel";
import { StatusBadge } from "../shared/status-badge";
import { ApiErrorState, DataSourceBadge } from "../shared/api-states";
import { LiveActivityList } from "../dashboard/live-activity-list";
import { mergeAlarms } from "../dashboard/live-dashboard-model";
import { activityAlertHref } from "../dashboard/activity-links";
import { ExpiryBadge } from "./vehicle-cells";
import { useFleetReference } from "./use-fleet-reference";
import { VehicleAssignmentPanel, VehicleRecentTrips } from "./vehicle-operations";
import { WRITES_PENDING } from "./vehicles-page";
import { DeviceEditPanel } from "./device-edit-panel";
import { useAccess, useActionGate } from "@/features/drive-vision/access/use-access";
import { TENANT_REQUIRED_HINT } from "../shared/tenant-required";
import type { DeviceStateDto } from "@/features/drive-vision/api/types";
import { GeoMap } from "../map/geo-map";
import type { MapMarker } from "../map/map-types";
import { REPORT_AGE_META, checkPosition, reportAge } from "../monitoring/live-fleet-model";
import { useRealtimeRefresh } from "./use-realtime-refresh";

/** Days of alarm history shown under "Recent events". */

function NotFound({ message }: { message: string }) {
  return (
    <Panel className="mt-6">
      <EmptyState
        icon={SearchX}
        title="Vehicle not found"
        description={message}
        action={
          <Button asChild variant="outline">
            <Link href={SCREEN_ROUTES.vehicles}>
              <ArrowLeft /> Back to Devices &amp; Assets
            </Link>
          </Button>
        }
      />
    </Panel>
  );
}

/**
 * Vehicle detail from GET /devices/{id}, with the device's latest state (GET /monitor/realtime?deviceIds=)
 * and alarms from the last 7 days (GET /alarms/ai, /alarms/routine with deviceIds), recent trips
 * (GET /trips?deviceId=) and assignment/work summary (GET /devices/{id}/summary, /driver-assignments).
 */
export function VehicleDetail({ vehicleId }: { vehicleId: string }) {
  const id = /^\d+$/.test(vehicleId) ? Number(vehicleId) : null;
  if (id === null) return <NotFound message="This link doesn't point to a device record." />;
  return <LiveVehicleDetail id={id} />;
}

/** Recent events always cover the last 7 IST calendar days (no filter on this card); links carry the same range. */
const EVENT_RANGE: DayRangeValue = { preset: "7d" };

function LiveVehicleDetail({ id }: { id: number }) {
  const ref = useFleetReference({ protocols: true });
  const [now] = useState(() => new Date());
  const access = useAccess();
  // Vendor-first alarm lists: [start of From day, start of the day after To day) IST, ending at `now` while running.
  const alarmWindow = useMemo(() => ({ ...dayRangeQuery(EVENT_RANGE, now, { capAtNow: true }), deviceIds: [id] }), [now, id]);

  const deviceQ = useApiQuery(`vehicle:${id}`, () => fleetService.getDevice(id));
  // Edit = devices.update (device.update; Safe-Fare Admin needs a selected tenant). Transfer / delete stay disabled.
  const editGate = useActionGate("devices.update");
  const [editing, setEditing] = useState(false);
  // Dependent reads wait for the device record, so an unknown id costs one request, not four.
  const found = !!deviceQ.data;
  const realtimeQ = useApiQuery(found ? `vehicle:${id}:realtime` : null, () => fleetService.realtime([id]));
  // Live position: the realtime read re-polled on Live Monitoring's interval; the map marker moves in place.
  useRealtimeRefresh(realtimeQ, found);
  const aiQ = useApiQuery(found ? `vehicle:${id}:ai:${alarmWindow.from}:${alarmWindow.to}` : null, () => fleetService.listAllAlarms("ai", alarmWindow));
  const routineQ = useApiQuery(found ? `vehicle:${id}:routine:${alarmWindow.from}:${alarmWindow.to}` : null, () => fleetService.listAllAlarms("routine", alarmWindow));

  const alarms = useMemo(() => (aiQ.data || routineQ.data ? mergeAlarms(aiQ.data?.items, routineQ.data?.items) : null), [aiQ.data, routineQ.data]);

  if (deviceQ.error) {
    if (isApiError(deviceQ.error) && deviceQ.error.status === 404) return <NotFound message={`${deviceQ.error.message || "Device not found"}${deviceQ.error.requestId ? ` (ref ${deviceQ.error.requestId})` : ""}.`} />;
    return (
      <Panel className="mt-6">
        <ApiErrorState error={deviceQ.error} onRetry={deviceQ.refetch} />
      </Panel>
    );
  }
  if (!deviceQ.data) return <LoadingSkeleton variant="card" className="mt-6" />;

  const d = deviceQ.data.data;
  const state = realtimeQ.data?.data.devices?.find((s) => s.deviceId === id);
  const driver = d.driver;
  const hasDriver = !!(driver && (driver.name || driver.phone || driver.card || driver.drivingLicense || driver.remark));
  const name = d.name ?? `Device ${d.id}`;

  return (
    <div>
      <Link href={SCREEN_ROUTES.vehicles} className="mb-3 inline-flex items-center gap-1 text-[13px] text-ink-muted hover:text-ink">
        <ArrowLeft className="size-3.5" /> All devices
      </Link>
      <PageHeader
        showTitle
        eyebrow={
          <>
            <DataSourceBadge source={deviceQ.data.source} />
            {state?.activeAlarm ? (
              <StatusBadge tone="danger" size="sm">
                Active alarm: {state.activeAlarm}
              </StatusBadge>
            ) : null}
          </>
        }
        title={name}
        description={[ref.objectType(d.objectTypeId), ref.group(d.groupId), state?.deviceTime ? `last report ${formatRelative(state.deviceTime, now)}` : null].filter(Boolean).join(" · ")}
        actions={
          <>
            <Button variant="outline" disabled title={WRITES_PENDING}>
              <ArrowLeftRight /> Transfer
            </Button>
            <Button variant="outline" disabled title={WRITES_PENDING}>
              <Trash2 /> Delete
            </Button>
            {editGate.allowed ? (
              <Button onClick={() => setEditing(true)} data-testid="device-edit-button">
                <Pencil /> Edit
              </Button>
            ) : editGate.tenantBlocked ? (
              <span title={TENANT_REQUIRED_HINT} className="inline-flex">
                <Button disabled data-testid="device-edit-button">
                  <Pencil /> Edit
                </Button>
              </span>
            ) : null}
          </>
        }
      />

      {editing ? (
        <DeviceEditPanel
          key={`${d.id}:${d.vendorUpdatedAt ?? ""}:${d.syncedAt ?? ""}`}
          device={d}
          models={ref.models}
          lockedLabels={{
            modelName: ref.model(d.modelId),
            protocol: ref.protocol(d.protocolCode),
            cameraCount: d.cameraCount !== undefined ? String(d.cameraCount) : "—",
            terminalNo: d.terminalNo ?? "—",
            groupId: ref.group(d.groupId),
            objectTypeId: ref.objectType(d.objectTypeId),
            driverGender: d.driver?.gender !== undefined ? String(d.driver.gender) : "—",
          }}
          open
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            deviceQ.refetch();
          }}
          onNeedsReload={() => deviceQ.refetch()}
        />
      ) : null}

      <div className="grid gap-4 xl:grid-cols-12">
        <Panel className="flex flex-col overflow-hidden xl:col-span-7">
          <PanelHeader title="Latest reported state" description={state?.deviceTime ? `Device time ${formatDateTime(state.deviceTime)}${state.receivedAt ? ` · received ${formatDateTime(state.receivedAt)}` : ""}` : "From the realtime feed"} />
          {realtimeQ.error ? (
            <ApiErrorState error={realtimeQ.error} onRetry={realtimeQ.refetch} compact />
          ) : !realtimeQ.data ? (
            <LoadingSkeleton />
          ) : !state ? (
            <EmptyState icon={MapPin} title="No reported state" description="The realtime feed returned no state for this device." className="py-8" />
          ) : (
            <>
              <div className="mx-5 flex items-center gap-2 rounded-xl bg-surface-muted/80 px-3 py-2.5 text-[13px]">
                <MapPin className="size-4 shrink-0 text-brand" aria-hidden />
                {typeof state.lat === "number" && typeof state.lon === "number" ? (
                  <span className="font-mono tabular">
                    {state.lat.toFixed(5)}, {state.lon.toFixed(5)}
                  </span>
                ) : (
                  <span className="text-ink-muted">No coordinates reported</span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2 p-5 sm:grid-cols-4">
                {[
                  ["Speed", typeof state.speedKmh === "number" ? `${state.speedKmh} km/h` : "—"],
                  ["Odometer", typeof state.mileageKm === "number" ? `${formatNumber(state.mileageKm)} km` : "—"],
                  ["Battery", typeof state.batteryPct === "number" ? `${state.batteryPct}%` : "—"],
                  ["Heading", typeof state.directionDeg === "number" ? `${state.directionDeg}°` : "—"],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-xl bg-surface-muted/80 px-3 py-2.5">
                    <p className="text-[11px] text-ink-muted">{label}</p>
                    <p className="text-[15px] font-semibold tabular">{value}</p>
                  </div>
                ))}
              </div>
              {/* <p className="px-5 pb-5 text-[11px] text-ink-subtle" title="These codes are returned by the API but their meanings aren't documented, so they aren't interpreted.">
                Raw codes (undocumented): status {state.statusCode ?? "—"} · position mode {state.positionMode ?? "—"} · network {state.networkType ?? "—"} · GSM signal {state.gsmSignal ?? "—"}
              </p> */}
              <DeviceLocationMap state={state} deviceId={id} name={name} updatedAt={realtimeQ.updatedAt} mountedAt={now} />
            </>
          )}
        </Panel>

        <div className="grid gap-4 xl:col-span-5">
          <Panel>
            <PanelHeader title="Device & SIM" />
            <dl className="divide-y divide-line px-5 pb-3">
              <DetailRow label="Device ID">
                <span className="font-mono tabular">{d.terminalNo ?? "—"}</span>
              </DetailRow>
              <DetailRow label="Model">{ref.model(d.modelId)}</DetailRow>
              <DetailRow label="Protocol">{ref.protocol(d.protocolCode)}</DetailRow>
              <DetailRow label="Object type">{ref.objectType(d.objectTypeId)}</DetailRow>
              <DetailRow label="Cameras">{d.cameraCount ?? "—"}{d.cameraLines?.length ? ` · channels ${d.cameraLines.join(", ")}` : ""}</DetailRow>
              <DetailRow label="SIM">
                <span className="font-mono text-xs tabular">{d.simNumber ?? "—"}</span>
              </DetailRow>
              <DetailRow label="Frame / VIN">{d.frameNo ?? "—"}</DetailRow>
              <DetailRow label="Plate colour">{d.plateColor ?? "—"}</DetailRow>
              <DetailRow label="Group">{ref.group(d.groupId)}</DetailRow>
              <DetailRow label="Last vendor sync">{d.syncedAt ? formatDateTime(d.syncedAt) : "Never"}</DetailRow>
            </dl>
          </Panel>
          <Panel>
            <PanelHeader title="Dates & reminders" />
            <dl className="divide-y divide-line px-5 pb-3">
              <DetailRow label="Activated">{d.activatedAt ? formatDate(d.activatedAt) : "—"}</DetailRow>
              <DetailRow label="Service expiry">
                <span className="inline-flex items-center gap-2">
                  {d.expiresAt ? formatDate(d.expiresAt) : "—"} <ExpiryBadge date={d.expiresAt} showOkDate={false} now={now} />
                </span>
              </DetailRow>
              <DetailRow label="Insurance due">
                <span className="inline-flex items-center gap-2">
                  {d.insuranceDueAt ? formatDate(d.insuranceDueAt) : "—"} <ExpiryBadge date={d.insuranceDueAt} expiredText="Overdue" showOkDate={false} now={now} />
                </span>
              </DetailRow>
              <DetailRow label="Next maintenance">
                <span className="inline-flex items-center gap-2">
                  {d.maintenanceDueAt ? formatDate(d.maintenanceDueAt) : "—"} <ExpiryBadge date={d.maintenanceDueAt} expiredText="Overdue" showOkDate={false} now={now} />
                </span>
              </DetailRow>
            </dl>
          </Panel>
        </div>

        <Panel className="xl:col-span-4">
          <PanelHeader title="Driver" description="Stored on the device record" />
          <div className="px-5 pb-5">
            {hasDriver ? (
              <dl className="divide-y divide-line">
                <DetailRow label="Name">{driver?.name || "—"}</DetailRow>
                <DetailRow label="Phone">{driver?.phone || "—"}</DetailRow>
                <DetailRow label="Card">{driver?.card || "—"}</DetailRow>
                <DetailRow label="Licence">{driver?.drivingLicense || "—"}</DetailRow>
                {driver?.remark ? <DetailRow label="Remark">{driver.remark}</DetailRow> : null}
              </dl>
            ) : (
              <EmptyState icon={UserRound} title="No driver recorded" description="This device record has no driver details." className="py-6" />
            )}
            {d.remark ? <p className="mt-3 rounded-xl border border-dashed border-line px-3 py-2 text-xs text-ink-muted">{d.remark}</p> : null}
          </div>
        </Panel>

        <Panel className="xl:col-span-4">
          <PanelHeader title="Recent events" description={dayRangeLabel(EVENT_RANGE, now)} />
          {aiQ.error && routineQ.error ? (
            <ApiErrorState
              error={aiQ.error}
              onRetry={() => {
                aiQ.refetch();
                routineQ.refetch();
              }}
              compact
            />
          ) : !alarms || aiQ.loading || routineQ.loading ? (
            <LoadingSkeleton variant="list" rows={3} />
          ) : (
            <>
              {aiQ.error || routineQ.error ? <p className="mx-5 rounded-xl bg-danger-soft px-3 py-2 text-xs text-danger">{aiQ.error ? "AI events" : "Routine alarms"} unavailable for this period — showing the rest.</p> : null}
              {/* Each row opens its own alert on Alerts & Events (same link as Fleet Overview › Recent activity). */}
              <LiveActivityList alarms={alarms} now={now} hrefFor={(a) => reachableHref(access, activityAlertHref(a, EVENT_RANGE))} />
            </>
          )}
        </Panel>

        <VehicleRecentTrips id={id} />
        <VehicleAssignmentPanel id={id} />
      </div>
    </div>
  );
}

/** Latest reported position of one device on the shared Google map, with a small info card for the marker. */
function DeviceLocationMap({ state, deviceId, name, updatedAt, mountedAt }: { state: DeviceStateDto; deviceId: number; name: string; updatedAt: number | null; mountedAt: Date }) {
  const [infoOpen, setInfoOpen] = useState(true);
  const pos = checkPosition(state);
  // "Now" advances with each realtime response so the report age stays honest between polls.
  const now = updatedAt ? new Date(updatedAt) : mountedAt;
  const age = reportAge(state, now);

  const markers: MapMarker[] = !pos.ok
    ? []
    : [
        {
          id: String(deviceId),
          lat: pos.lat,
          lon: pos.lon,
          color: REPORT_AGE_META[age].color,
          statusLabel: REPORT_AGE_META[age].label,
          heading: state.directionDeg,
          showHeading: age === "current" && (state.speedKmh ?? 0) > 0,
          label: name,
          alarm: !!state.activeAlarm,
        },
      ];
  // Fitted once when the map is ready (fitKey is the device); later positions move the marker without moving the
  // camera, so manual panning isn't undone. "Recenter on device" fits to the current position.
  const fitPoints = pos.ok ? [{ lat: pos.lat, lon: pos.lon }] : [];

  return (
    <div className="flex min-h-[420px] flex-1 flex-col px-5 pb-5" data-testid="device-location-map">
      {!pos.ok ? (
        <div className="grid flex-1 place-items-center rounded-[18px] border border-dashed border-line bg-surface-muted/50">
          <EmptyState icon={MapPinOff} title="Location unavailable" description={`${pos.reason}. The map appears once the device reports a valid GPS position.`} className="py-8" />
        </div>
      ) : (
        <GeoMap
          className="min-h-[420px] flex-1"
          ariaLabel={`${name} latest location`}
          markers={markers}
          selectedId={infoOpen ? String(deviceId) : null}
          onMarkerClick={() => setInfoOpen((o) => !o)}
          fitPoints={fitPoints}
          fitKey={deviceId}
          fitLabel="Recenter on device"
          showLegend={false}
          dataNote="Latest reported position"
        >
          {infoOpen ? (
            <div
              role="dialog"
              aria-label={`${name} location details`}
              className="absolute top-[60px] left-2.5 z-20 w-[250px] max-w-[calc(100%-80px)] rounded-2xl border border-line bg-surface p-3 shadow-pop sm:top-2.5"
            >
              <div className="flex items-start gap-2.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-brand-tint text-brand-deep">
                  <Truck className="size-4" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold">{name}</p>
                  <p className="truncate font-mono text-[11px] text-ink-muted">{state.terminalNo ?? "—"}</p>
                </div>
                <button type="button" onClick={() => setInfoOpen(false)} aria-label="Close location details" className="grid size-6 shrink-0 place-items-center rounded-full text-ink-muted hover:bg-surface-muted hover:text-ink">
                  <X className="size-3.5" />
                </button>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <StatusBadge tone={age === "current" ? "success" : age === "recent" ? "warning" : "neutral"} size="sm">
                  {REPORT_AGE_META[age].label}
                </StatusBadge>
                {state.activeAlarm ? (
                  <StatusBadge tone="danger" size="sm">
                    Alarm: {state.activeAlarm}
                  </StatusBadge>
                ) : null}
              </div>
              <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[11.5px]">
                <dt className="text-ink-muted">Position</dt>
                <dd className="font-mono tabular">
                  {pos.lat.toFixed(5)}, {pos.lon.toFixed(5)}
                </dd>
                <dt className="text-ink-muted">Speed</dt>
                <dd className="tabular">{typeof state.speedKmh === "number" ? `${state.speedKmh} km/h` : "—"}</dd>
                <dt className="text-ink-muted">Last report</dt>
                <dd>{state.deviceTime ? `${formatDateTime(state.deviceTime)} (${formatRelative(state.deviceTime, now)})` : "—"}</dd>
              </dl>
            </div>
          ) : null}
        </GeoMap>
      )}
    </div>
  );
}
