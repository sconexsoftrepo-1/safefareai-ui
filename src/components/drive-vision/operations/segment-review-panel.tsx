"use client";

import { useState } from "react";
import { CheckCircle2, Route as RouteIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { operationsService } from "@/features/drive-vision/api/operations-service";
import { describeApiError } from "@/features/drive-vision/api/errors";
import type { SegmentDecision, SegmentRow } from "@/features/drive-vision/api/types";
import { useApiQuery } from "@/features/drive-vision/hooks/use-api-query";
import { useCan } from "@/features/drive-vision/access/use-access";
import { formatNumber } from "@/features/drive-vision/utils/format";
import { Panel } from "../shared/panel";
import { ApiErrorState } from "../shared/api-states";
import { EmptyState, LoadingSkeleton } from "../shared/feedback";
import { toast } from "../shared/toast-provider";
import { SegmentCard, SegmentDecisionDialog } from "./journey-detail";

const PAGE_SIZE = 20;

/**
 * Trip segment review queue (GET /dispatches/trip-segments/review, dispatch.read). A REVIEW segment is a vendor trip
 * that also lies inside another dispatch of the vehicle; it is not counted toward any journey distance until a user
 * with dispatch.update accepts or rejects it (POST /dispatches/{id}/trip-segments/{segmentId}/resolve). After a
 * decision the queue and the related journey are re-read.
 */
export function SegmentReviewPanel({ version, onChanged, onOpenJourney }: { version: number; onChanged: () => void; onOpenJourney: (dispatchId: number) => void }) {
  const [page, setPage] = useState(1);
  const [local, setLocal] = useState(0);
  const q = useApiQuery(`dispatch:segment-review:${page}:${version}:${local}`, () => operationsService.segmentReviewQueue({ pageNumber: page, pageSize: PAGE_SIZE }));
  const canResolve = useCan("dispatch.update");
  const [edit, setEdit] = useState<{ seg: SegmentRow; decision: SegmentDecision; note: string } | null>(null);
  const total = q.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  async function resolve() {
    if (!edit || typeof edit.seg.id !== "number" || typeof edit.seg.dispatchId !== "number") return;
    try {
      const res = await operationsService.resolveSegment(edit.seg.dispatchId, edit.seg.id, { decision: edit.decision, ...(edit.note.trim() ? { note: edit.note.trim() } : {}) });
      toast.success(edit.decision === "ACCEPT" ? "Segment accepted" : "Segment rejected", { description: res.status ? `Server status: ${res.status}` : undefined });
      setLocal((n) => n + 1);
      onChanged();
    } catch (err) {
      toast.error("The server rejected the decision", { description: describeApiError(err) });
      throw err;
    }
  }

  return (
    <Panel>
      {q.error && !q.data ? (
        <ApiErrorState error={q.error} onRetry={q.refetch} />
      ) : !q.data ? (
        <LoadingSkeleton variant="list" rows={4} />
      ) : q.data.items.length === 0 ? (
        <EmptyState icon={CheckCircle2} title="Nothing to review" description="No vendor trip segments are waiting for a decision." />
      ) : (
        <div className="space-y-3 p-4">
          <p className="text-[12.5px] text-ink-muted">
            {formatNumber(total)} segment{total === 1 ? "" : "s"} in review. Segments in review are not counted in any journey distance until resolved.
          </p>
          <ul className="space-y-3">
            {q.data.items.map((g, i) => (
              <li key={g.id ?? i} className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                  <p className="min-w-0">
                    <span className="font-semibold text-ink">{g.dispatchTitle ?? `Dispatch ${g.dispatchId ?? "?"}`}</span>
                    {g.driverName ? <span className="text-ink-muted"> · {g.driverName}</span> : null}
                    {typeof g.dispatchId === "number" ? <span className="text-ink-muted"> · #{g.dispatchId}</span> : null}
                  </p>
                  {typeof g.dispatchId === "number" ? (
                    <Button size="sm" variant="ghost" onClick={() => onOpenJourney(g.dispatchId as number)}>
                      <RouteIcon /> Journey
                    </Button>
                  ) : null}
                </div>
                <SegmentCard seg={g} actions={canResolve && g.status === "REVIEW" && typeof g.dispatchId === "number" ? (decision) => setEdit({ seg: g, decision, note: "" }) : undefined} />
              </li>
            ))}
          </ul>
          {pages > 1 ? (
            <div className="flex items-center justify-end gap-2 text-[12.5px]">
              <Button size="sm" variant="outline" disabled={page <= 1 || q.refreshing} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <span className="tabular text-ink-muted">
                Page {page} of {pages}
              </span>
              <Button size="sm" variant="outline" disabled={page >= pages || q.refreshing} onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
            </div>
          ) : null}
        </div>
      )}
      <SegmentDecisionDialog edit={edit} onChange={setEdit} onConfirm={resolve} />
    </Panel>
  );
}
