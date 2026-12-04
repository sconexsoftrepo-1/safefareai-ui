import { SEVERITY_LABEL, SEVERITY_NAMES, SEVERITY_NUMBER, severityFilterValues, type SeverityNumber } from "@/features/drive-vision/utils/severity";
import { cn } from "@/lib/utils";

const ACTIVE: Record<SeverityNumber, string> = {
  1: "border-danger bg-danger text-white",
  2: "border-serious bg-serious-soft text-serious",
  3: "border-info bg-info-soft text-info",
  4: "border-ink-subtle bg-surface-muted text-ink",
};

/**
 * Severity filter for the live alert lists: four toggles shown by label, holding the numeric values the API takes
 * (GET /alerts `severity`, e.g. 1 and 2). None selected = any severity.
 */
export function SeverityFilter({ value, onChange }: { value: readonly number[]; onChange: (next: SeverityNumber[]) => void }) {
  const selected = new Set(severityFilterValues(value));
  return (
    <div role="group" aria-label="Severity" className="flex h-10 items-center gap-1 rounded-xl border border-line bg-surface px-1">
      {SEVERITY_NAMES.map((name) => {
        const n = SEVERITY_NUMBER[name];
        const on = selected.has(n);
        return (
          <button
            key={name}
            type="button"
            aria-pressed={on}
            data-severity-value={n}
            onClick={() => onChange(severityFilterValues(on ? [...selected].filter((x) => x !== n) : [...selected, n]))}
            className={cn(
              "h-7 rounded-lg border px-2 text-[12px] font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none",
              on ? ACTIVE[n] : "border-transparent text-ink-muted hover:bg-surface-muted hover:text-ink"
            )}
          >
            {SEVERITY_LABEL[name]}
          </button>
        );
      })}
    </div>
  );
}
