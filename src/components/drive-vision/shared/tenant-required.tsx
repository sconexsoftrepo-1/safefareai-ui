"use client";

import { Building2, Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { tenantContextScreens, type ScreenKey } from "@/features/drive-vision/access/access-policy";
import { useAccess, useTenantContext } from "@/features/drive-vision/access/use-access";
import { TenantSwitcher } from "../app-shell/tenant-switcher";

export const TENANT_REQUIRED_HINT = "Select a tenant first: in all-tenants mode the server can't tell which tenant a new or changed record belongs to.";

/**
 * A create action the Safe-Fare Admin may perform but only inside a tenant (class A). Rendered disabled
 * with the reason; it never sends a request.
 */
export function TenantRequiredButton({ label, size }: { label: string; size?: "sm" | "default" }) {
  return (
    <span title={TENANT_REQUIRED_HINT} className="inline-flex">
      <Button size={size} disabled aria-describedby="tenant-required-hint" data-testid="tenant-required-action">
        <Plus /> {label}
      </Button>
      <span id="tenant-required-hint" className="sr-only">
        {TENANT_REQUIRED_HINT}
      </span>
    </span>
  );
}

/**
 * The tenant context of a screen whose records belong to one tenant (Safe-Fare Admin only):
 * - All-tenants mode: a banner — "Viewing all tenants" with a Select tenant action.
 * - A tenant selected: a compact "Tenant: <name>" indicator with a Change tenant action.
 * Both actions open the top bar's TenantSwitcher popover (same context, search and switching), so the user picks a
 * tenant without leaving the page. One container and one switcher instance for both states, so a switch started
 * here (and its unsaved-changes prompt) isn't unmounted when the state flips.
 */
export function TenantScopeNotice({ screen }: { screen: ScreenKey }) {
  const access = useAccess();
  const ctx = useTenantContext();
  if (!tenantContextScreens(access).has(screen)) return null;
  const selected = ctx.isTenantSelected;
  const name = ctx.selectedTenantName ?? ctx.selectedTenantCode ?? `Tenant ${ctx.selectedTenantId}`;
  return (
    <div
      className={cn("mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-line/70 bg-surface px-4 text-[13px] text-ink-muted shadow-card", selected ? "py-2" : "py-3")}
      role="status"
      data-testid={selected ? "tenant-context-indicator" : "tenant-scope-notice"}
    >
      <Building2 className="size-4 shrink-0 text-brand" aria-hidden />
      {selected ? (
        <p className="min-w-0 flex-1 truncate">
          Tenant: <span className="font-medium text-ink">{name}</span>
          {ctx.selectedTenantCode && ctx.selectedTenantName ? <span className="ml-1.5 font-mono text-[11px]">{ctx.selectedTenantCode}</span> : null}
        </p>
      ) : (
        <p className="min-w-0 flex-1">
          <span className="font-medium text-ink">Viewing all tenants.</span> Select a tenant to view or manage tenant-specific records.
        </p>
      )}
      <TenantSwitcher
        align="end"
        trigger={({ pending, isTenantSelected }) => (
          <Button size="sm" variant={isTenantSelected ? "ghost" : "outline"} className="min-h-9" disabled={pending} data-testid="tenant-notice-action">
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
            {isTenantSelected ? "Change tenant" : "Select tenant"}
          </Button>
        )}
      />
    </div>
  );
}
