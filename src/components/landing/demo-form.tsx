"use client";

import { useState } from "react";
import { ArrowRight, Info } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormField, fieldA11y } from "@/components/drive-vision/shared/form-field";
import { cn } from "@/lib/utils";
import {
  DEMO_NOT_CONNECTED_MESSAGE,
  DEMO_REQUEST_LABELS as LABELS,
  DEMO_REQUEST_MAX_LENGTH as MAX,
  EMPTY_DEMO_REQUEST,
  FLEET_TYPES,
  submitDemoRequest,
  validateDemoRequest,
  type DemoRequestErrors,
  type DemoRequestField,
} from "./demo-request-model";
import { arrowOnHover, primaryButton } from "./site-ui";

const FIELD = "h-11 bg-site-bg text-[15px] md:text-[15px]";
const FIELD_IDS: Record<DemoRequestField, string> = { name: "demo-name", email: "demo-email", company: "demo-company", fleetType: "demo-fleet" };
const TEXT_FIELDS = [
  { field: "name", type: "text", autoComplete: "name", placeholder: "Your name" },
  { field: "email", type: "email", autoComplete: "email", placeholder: "Your work email" },
  { field: "company", type: "text", autoComplete: "organization", placeholder: "Your company" },
] as const;

export function DemoForm() {
  const [form, setForm] = useState(EMPTY_DEMO_REQUEST);
  const [errors, setErrors] = useState<DemoRequestErrors>({});
  const [notSent, setNotSent] = useState(false);

  const set = (field: DemoRequestField, value: string) => {
    setForm((f) => ({ ...f, [field]: value }));
    setNotSent(false);
    if (errors[field]) setErrors((e) => ({ ...e, [field]: undefined }));
  };

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const found = validateDemoRequest(form);
    setErrors(found);
    setNotSent(false);
    const first = (Object.keys(FIELD_IDS) as DemoRequestField[]).find((f) => found[f]);
    if (first) {
      document.getElementById(FIELD_IDS[first])?.focus();
      return;
    }
    // The entries stay in the form: nothing was sent, so nothing is cleared.
    setNotSent(submitDemoRequest().status === "not-connected");
  }

  return (
    <form id="demo-form" onSubmit={onSubmit} noValidate aria-labelledby="demo-form-title" className="self-start rounded-2xl bg-white p-5 text-ink shadow-[0_24px_60px_-24px_rgb(0_0_0/0.55)] sm:p-7">
      <h3 id="demo-form-title" className="text-xl font-bold tracking-[-0.02em] text-site-navy">
        Request a Demo
      </h3>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        {TEXT_FIELDS.map(({ field, ...input }) => (
          <FormField key={field} id={FIELD_IDS[field]} label={LABELS[field]} error={errors[field]} required>
            <Input {...fieldA11y(FIELD_IDS[field], errors[field])} {...input} name={field} maxLength={MAX[field]} value={form[field]} onChange={(e) => set(field, e.target.value)} className={FIELD} required />
          </FormField>
        ))}
        <FormField id={FIELD_IDS.fleetType} label={LABELS.fleetType} error={errors.fleetType} required>
          <Select value={form.fleetType} onValueChange={(v) => set("fleetType", v)}>
            <SelectTrigger {...fieldA11y(FIELD_IDS.fleetType, errors.fleetType)} aria-required className="w-full bg-site-bg text-[15px] data-[size=default]:h-11">
              <SelectValue placeholder="Select fleet type" />
            </SelectTrigger>
            <SelectContent position="popper">
              {FLEET_TYPES.map((t) => (
                <SelectItem key={t} value={t}>
                  {t}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
      </div>
      <button type="submit" className={cn(primaryButton, "mt-5 w-full")}>
        Request a Demo
        <ArrowRight className={cn(arrowOnHover, "size-[18px]")} aria-hidden />
      </button>
      {notSent ? (
        <p role="alert" className="mt-4 flex items-start gap-2 rounded-xl bg-warning-soft px-3 py-2.5 text-[13px] text-warning">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          {DEMO_NOT_CONNECTED_MESSAGE}
        </p>
      ) : null}
    </form>
  );
}
