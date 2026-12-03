"use client";

import { useId, useMemo, useRef, useState } from "react";
import { Check, ChevronsUpDown, Loader2, Search, TriangleAlert, type LucideIcon } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

import { filterOptions, type PickOption } from "./searchable-select-model";

export type { PickOption };

/**
 * A searchable single-select: a trigger showing the selected value (with its identifier) and a popover with a search
 * field and a keyboard-navigable list. Shows loading, error and empty states.
 */
export function SearchableSelect({
  id,
  value,
  options,
  onChange,
  placeholder,
  searchPlaceholder = "Search…",
  loading = false,
  error = null,
  emptyText = "Nothing found",
  invalid = false,
  icon: Icon,
}: {
  id: string;
  value: string;
  options: readonly PickOption[];
  onChange: (value: string) => void;
  placeholder: string;
  searchPlaceholder?: string;
  loading?: boolean;
  error?: string | null;
  emptyText?: string;
  invalid?: boolean;
  icon?: LucideIcon;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const selected = options.find((o) => o.value === value) ?? null;
  const shown = useMemo(() => filterOptions(options, query), [options, query]);

  const choose = (o: PickOption) => {
    onChange(o.value);
    setOpen(false);
    setQuery("");
  };
  const moveTo = (i: number) => {
    const next = Math.max(0, Math.min(shown.length - 1, i));
    setActive(next);
    listRef.current?.querySelectorAll("[role=option]")[next]?.scrollIntoView({ block: "nearest" });
  };

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setActive(Math.max(0, shown.findIndex((x) => x.value === value)));
        else setQuery("");
      }}
    >
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-invalid={invalid || undefined}
          className={cn(
            "flex h-11 w-full items-center gap-2.5 rounded-[12px] border bg-surface px-3 text-left text-[13px] transition-colors hover:border-ink-subtle focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:outline-none",
            invalid ? "border-danger" : "border-line"
          )}
        >
          {Icon ? <Icon className="size-4 shrink-0 text-ink-subtle" aria-hidden /> : null}
          <span className="min-w-0 flex-1">
            {selected ? (
              <>
                <span className="block truncate font-semibold text-ink">{selected.label}</span>
                {selected.hint ? <span className="block truncate text-[11px] leading-tight text-ink-muted">{selected.hint}</span> : null}
              </>
            ) : (
              <span className="text-ink-subtle">{loading ? "Loading…" : placeholder}</span>
            )}
          </span>
          {loading ? <Loader2 className="size-4 shrink-0 animate-spin text-ink-subtle" aria-hidden /> : <ChevronsUpDown className="size-4 shrink-0 text-ink-subtle" aria-hidden />}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] min-w-[240px] p-0">
        <div className="flex items-center gap-2 border-b border-line px-3">
          <Search className="size-4 text-ink-subtle" aria-hidden />
          <input
            autoFocus
            aria-label={searchPlaceholder}
            aria-controls={listId}
            aria-activedescendant={shown[active] ? `${listId}-${active}` : undefined}
            className="h-10 min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-ink-subtle"
            placeholder={searchPlaceholder}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                moveTo(active + 1);
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                moveTo(active - 1);
              } else if (e.key === "Enter" && shown[active]) {
                e.preventDefault();
                choose(shown[active]);
              }
            }}
          />
        </div>
        {error ? (
          <p className="flex items-start gap-2 px-3 py-3 text-[12.5px] text-danger" role="alert">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {error}
          </p>
        ) : loading && !options.length ? (
          <p className="flex items-center gap-2 px-3 py-3 text-[12.5px] text-ink-muted">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Loading…
          </p>
        ) : shown.length === 0 ? (
          <p className="px-3 py-3 text-[12.5px] text-ink-muted">{options.length ? "No match for this search" : emptyText}</p>
        ) : (
          <ul ref={listRef} id={listId} role="listbox" className="max-h-64 overflow-auto py-1">
            {shown.map((o, i) => (
              <li
                key={o.value}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={o.value === value}
                className={cn("mx-1 flex cursor-pointer items-center gap-2 rounded-[8px] px-2.5 py-2", i === active && "bg-surface-muted")}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(o)}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-ink">{o.label}</span>
                  {o.hint ? <span className="block truncate text-[11px] text-ink-muted">{o.hint}</span> : null}
                </span>
                {o.value === value ? <Check className="size-4 shrink-0 text-brand" aria-hidden /> : null}
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
