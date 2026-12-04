import { AlertOctagon } from "lucide-react";
import { resolveSeverity } from "@/features/drive-vision/utils/severity";
import { cn } from "@/lib/utils";
import { StatusBadge } from "./status-badge";

/**
 * The alarm severity badge used by every alert, event and notification list. Backend `severityName` first; the numeric
 * `severity` only as the rollout fallback (utils/severity.ts). Critical is solid red with an icon so it stands out;
 * Moderate orange, General blue, Notice grey. An unclassified (null) severity is never shown as a level:
 * `unknown="dash"` (default) prints "—", "badge" a neutral "Unclassified" pill, "hide" nothing.
 */
export function SeverityBadge({
  severityName,
  severity,
  size = "sm",
  unknown = "dash",
  className,
}: {
  severityName?: string | null;
  severity?: number | null;
  size?: "sm" | "md";
  unknown?: "dash" | "badge" | "hide";
  className?: string;
}) {
  const s = resolveSeverity({ severityName, severity });
  if (!s) {
    if (unknown === "hide") return null;
    if (unknown === "badge")
      return (
        <StatusBadge size={size} tone="neutral" className={cn("shrink-0", className)}>
          <span data-severity="UNCLASSIFIED">Unclassified</span>
        </StatusBadge>
      );
    return (
      <span className={cn("text-ink-subtle", className)} data-severity="UNCLASSIFIED">
        —
      </span>
    );
  }
  if (s.name === "CRITICAL")
    return (
      <span
        className={cn("inline-flex shrink-0 items-center gap-1 rounded-full bg-danger font-semibold whitespace-nowrap text-white", size === "sm" ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs", className)}
        data-severity={s.name}
      >
        <AlertOctagon className={size === "sm" ? "size-3" : "size-3.5"} aria-hidden />
        {s.label}
      </span>
    );
  return (
    <StatusBadge size={size} tone={s.tone} className={cn("shrink-0", className)}>
      <span data-severity={s.name}>{s.label}</span>
    </StatusBadge>
  );
}
