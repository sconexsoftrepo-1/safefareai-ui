"use client";

import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  DAY_RANGE_PRESET_LABEL,
  DEFAULT_DAY_RANGE_PRESETS,
  dayRangeDates,
  dayRangeError,
  type DayRangeDates,
  type DayRangePreset,
  type DayRangeValue,
} from "@/features/drive-vision/utils/time";
import { SegmentedControl } from "./filter-bar";

type Choice = DayRangePreset | "custom";

/**
 * Shared date-only range filter: quick picks (Today / Last 7 days / Last 30 days by default) plus From and To IST
 * calendar days, both inclusive. Picking a preset fills both dates; editing a date switches to Custom. An incomplete or
 * reversed pair is held here with an inline message and never reaches `onChange`, so screens only fetch valid ranges.
 * Screens turn the value into request parameters with dayRangeQuery (date-times, [from, to)) or dayRangePlainDates.
 */
export function DateRangePicker({
  value,
  onChange,
  now,
  presets = DEFAULT_DAY_RANGE_PRESETS,
  label = "Date range",
  size = "md",
  className,
}: {
  value: DayRangeValue;
  onChange: (value: DayRangeValue) => void;
  /** The screen's reference time; presets are resolved on its IST day. */
  now: Date;
  presets?: readonly DayRangePreset[];
  label?: string;
  size?: "sm" | "md";
  className?: string;
}) {
  const id = useId();
  const resolved = dayRangeDates(value, now);
  // An edit in progress that isn't a usable range yet; cleared whenever the committed value changes.
  const [draft, setDraft] = useState<{ base: DayRangeValue; dates: DayRangeDates } | null>(null);
  const activeDraft = draft && draft.base === value ? draft.dates : null;
  const shown = activeDraft ?? resolved;
  const error = activeDraft ? dayRangeError(activeDraft.fromDate, activeDraft.toDate) : null;

  const edit = (patch: Partial<DayRangeDates>) => {
    const next = { ...shown, ...patch };
    if (dayRangeError(next.fromDate, next.toDate)) {
      setDraft({ base: value, dates: next });
      return;
    }
    setDraft(null);
    if (value.preset !== "custom" || value.fromDate !== next.fromDate || value.toDate !== next.toDate) onChange({ preset: "custom", ...next });
  };
  const choose = (choice: Choice) => {
    setDraft(null);
    if (choice === "custom") {
      if (value.preset !== "custom") onChange({ preset: "custom", ...resolved });
    } else if (choice !== value.preset) {
      onChange({ preset: choice });
    }
  };

  const inputClass = cn("w-[9.5rem]", size === "sm" ? "h-8" : "h-9");
  const options: { value: Choice; label: string }[] = [...presets.map((p) => ({ value: p, label: DAY_RANGE_PRESET_LABEL[p] })), { value: "custom", label: "Custom" }];
  const active: Choice = activeDraft ? "custom" : value.preset;

  return (
    <div role="group" aria-label={label} className={cn("flex min-w-0 flex-wrap items-center gap-2", className)}>
      <SegmentedControl<Choice> label={`${label}: quick pick`} size={size} value={active} onChange={choose} options={options} />
      <label className="inline-flex items-center gap-1.5 text-[12.5px] text-ink-muted">
        From
        <Input
          type="date"
          aria-label="From date (IST)"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className={inputClass}
          value={shown.fromDate}
          max={shown.toDate || undefined}
          onChange={(e) => edit({ fromDate: e.target.value })}
        />
      </label>
      <label className="inline-flex items-center gap-1.5 text-[12.5px] text-ink-muted">
        To
        <Input
          type="date"
          aria-label="To date (IST), inclusive"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className={inputClass}
          value={shown.toDate}
          min={shown.fromDate || undefined}
          onChange={(e) => edit({ toDate: e.target.value })}
        />
      </label>
      {error ? (
        <p id={`${id}-error`} role="alert" className="basis-full text-xs text-danger">
          {error} Showing {resolved.fromDate === resolved.toDate ? resolved.fromDate : `${resolved.fromDate} to ${resolved.toDate}`}.
        </p>
      ) : null}
    </div>
  );
}
