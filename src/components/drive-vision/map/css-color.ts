/**
 * Resolves a colour written for CSS (a theme variable, with or without a fallback, or a plain colour) to a value the
 * Google Maps JS API accepts as strokeColor / fillColor. Google Maps can't read CSS expressions, so `var(...)` must
 * never reach it.
 *
 * Follows CSS rules: `var(--name, fallback)` is the variable's value when the variable is defined (non-empty), else the
 * fallback; fallbacks and variable values may themselves be `var(...)`. Pure: the variable lookup is passed in.
 */

/** Used when nothing usable is found (the map's previous default). */
export const DEFAULT_ROUTE_COLOR = "#334155";

const MAX_DEPTH = 8;
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const FUNCTIONAL = /^(?:rgba?|hsla?)\(\s*[^()]*\)$/i;
const NAMED = /^[a-z]+$/i;

/** True for colour values Google Maps understands: hex, rgb()/rgba()/hsl()/hsla(), or a CSS colour name. */
export function isPlainColor(value: string): boolean {
  const v = value.trim();
  return HEX.test(v) || FUNCTIONAL.test(v) || (NAMED.test(v) && !/^(?:inherit|initial|unset|revert|currentcolor|transparent)$/i.test(v));
}

/** `var(--name)` / `var(--name, fallback)` → { name, fallback }; null when `value` isn't a single var() expression. */
export function parseCssVar(value: string): { name: string; fallback: string | null } | null {
  const v = value.trim();
  const m = /^var\(\s*(--[\w-]+)\s*(,|\))/.exec(v);
  if (!m || !v.endsWith(")")) return null;
  if (m[2] === ")") return m[0].length === v.length ? { name: m[1], fallback: null } : null;
  // The fallback runs to the var()'s own closing parenthesis; it may contain commas and nested parentheses.
  const inner = v.slice(m[0].length);
  let depth = 0;
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (c === "(") depth++;
    else if (c === ")") {
      if (depth === 0) return i === inner.length - 1 ? { name: m[1], fallback: inner.slice(0, i).trim() || null } : null;
      depth--;
    }
  }
  return null;
}

/**
 * The colour `value` stands for. `lookup(name)` returns a custom property's value ("" when undefined), e.g. from
 * getComputedStyle(el).getPropertyValue(name). Anything unusable gives `fallback`.
 */
export function resolveCssColor(value: string | null | undefined, lookup: (name: string) => string, fallback = DEFAULT_ROUTE_COLOR): string {
  let current = (value ?? "").trim();
  for (let depth = 0; depth < MAX_DEPTH; depth++) {
    if (isPlainColor(current)) return current;
    const parsed = parseCssVar(current);
    if (!parsed) return fallback;
    const own = lookup(parsed.name).trim();
    if (own) current = own;
    else if (parsed.fallback) current = parsed.fallback;
    else return fallback;
  }
  return fallback;
}
