/**
 * Count-up for an approved metric, kept as the text to publish ("1,200+", "₹2.5 Cr", "1,25,000"). Pure, so it is unit-tested.
 * The number inside the text is what counts; everything around it, its decimals and its digit grouping are kept.
 */
export interface CountTarget {
  prefix: string;
  suffix: string;
  value: number;
  decimals: number;
  /** null: the published text has no digit grouping. */
  locale: "en-IN" | "en-US" | null;
}

const NUMBER = /\d[\d,]*(?:\.\d+)?/;

/** null when the text holds no number (a placeholder or a label): it is shown as it is and never animated. */
export function parseCount(text: string): CountTarget | null {
  const match = NUMBER.exec(text);
  if (!match) return null;
  const digits = match[0];
  const value = Number(digits.replaceAll(",", ""));
  if (!Number.isFinite(value)) return null;
  return {
    prefix: text.slice(0, match.index),
    suffix: text.slice(match.index + digits.length),
    value,
    decimals: digits.split(".")[1]?.length ?? 0,
    locale: !digits.includes(",") ? null : /,\d{2},/.test(digits) ? "en-IN" : "en-US",
  };
}

/** The text at `progress` (0–1). At 1 it is the published text itself, not a re-formatted copy. */
export function countText(text: string, target: CountTarget, progress: number): string {
  if (progress >= 1) return text;
  const eased = 1 - (1 - Math.max(0, progress)) ** 3;
  const n = (target.value * eased).toLocaleString(target.locale ?? "en-US", {
    useGrouping: target.locale !== null,
    minimumFractionDigits: target.decimals,
    maximumFractionDigits: target.decimals,
  });
  return `${target.prefix}${n}${target.suffix}`;
}
