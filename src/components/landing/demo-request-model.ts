/**
 * Demo-request form model. Pure, so the rules are unit-tested.
 *
 * The backend has no public contact / demo-request operation (checked against the saved and the live OpenAPI documents:
 * the only operations without authentication are POST /auth/login and POST /auth/refresh). Until one exists,
 * `submitDemoRequest` reports "not-connected": nothing is sent or stored, and the form says so. When the endpoint is
 * available, send the request here with the existing API client (`api.post(path, body, { auth: false })`).
 */
export const FLEET_TYPES = ["Bus Fleet", "Cab Fleet", "Mini Bus & Van", "Mixed Fleet", "Other"] as const;

export interface DemoRequestForm {
  name: string;
  email: string;
  company: string;
  fleetType: string;
}

export type DemoRequestField = keyof DemoRequestForm;
export type DemoRequestErrors = Partial<Record<DemoRequestField, string>>;

export const EMPTY_DEMO_REQUEST: DemoRequestForm = { name: "", email: "", company: "", fleetType: "" };
export const DEMO_REQUEST_LABELS: Record<DemoRequestField, string> = { name: "Name", email: "Work email", company: "Company name", fleetType: "Fleet type" };
export const DEMO_REQUEST_MAX_LENGTH = { name: 100, email: 254, company: 150 } as const;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/;

export function validateDemoRequest(form: DemoRequestForm): DemoRequestErrors {
  const errors: DemoRequestErrors = {};
  for (const field of ["name", "email", "company"] as const) {
    const value = form[field].trim();
    if (!value) errors[field] = `${DEMO_REQUEST_LABELS[field]} is required.`;
    else if (value.length > DEMO_REQUEST_MAX_LENGTH[field]) errors[field] = `${DEMO_REQUEST_LABELS[field]} must be at most ${DEMO_REQUEST_MAX_LENGTH[field]} characters.`;
  }
  if (!errors.email && !EMAIL.test(form.email.trim())) errors.email = "Enter a valid work email address.";
  if (!(FLEET_TYPES as readonly string[]).includes(form.fleetType)) errors.fleetType = "Select a fleet type.";
  return errors;
}

export type DemoRequestResult = { status: "not-connected" };

export function submitDemoRequest(): DemoRequestResult {
  return { status: "not-connected" };
}

export const DEMO_NOT_CONNECTED_MESSAGE = "Online demo requests aren't available yet, so your details have not been sent or saved.";
