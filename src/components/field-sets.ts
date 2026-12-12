import type { FieldDef } from "@/components/data-form";

const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");
const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));

export const companyFields = (c?: Record<string, unknown> | null): FieldDef[] => [
  { name: "name", label: "Company name", required: true, defaultValue: s(c?.name) || "Al-Hameed Construction" },
  { name: "registrationNo", label: "Business registration no.", defaultValue: s(c?.registrationNo) },
  { name: "address", label: "Business address", defaultValue: s(c?.address), wide: true },
  { name: "city", label: "City", defaultValue: s(c?.city) },
  { name: "country", label: "Country", defaultValue: s(c?.country) || "Pakistan" },
  { name: "phone", label: "Phone", type: "tel", defaultValue: s(c?.phone) },
  { name: "email", label: "Email", type: "email", defaultValue: s(c?.email) },
  { name: "website", label: "Website", defaultValue: s(c?.website) },
  { name: "currency", label: "Currency", defaultValue: s(c?.currency) || "PKR", hint: "3-letter code, default PKR" },
  { name: "financialYear", label: "Financial year starts (MM-DD)", defaultValue: s(c?.financialYear) || "07-01" },
  { name: "timeZone", label: "Time zone", defaultValue: s(c?.timeZone) || "Asia/Karachi" },
  { name: "selfApprovalLimit", label: "Self-approval limit (PKR)", defaultValue: s(c?.selfApprovalLimit) || "0", hint: "0 = every entry must be approved by a different administrator (recommended). A higher value lets an admin approve their own small entries." },
];

export const employeeFields = (e?: Record<string, unknown> | null): FieldDef[] => [
  { name: "name", label: "Name", required: true, defaultValue: s(e?.name) },
  { name: "position", label: "Position / role", defaultValue: s(e?.position), hint: "e.g. AutoCAD / 2D Drawings" },
  { name: "department", label: "Department", defaultValue: s(e?.department) },
  { name: "phone", label: "Contact", type: "tel", defaultValue: s(e?.phone) },
  { name: "email", label: "Email", type: "email", defaultValue: s(e?.email) },
  { name: "joiningDate", label: "Joining date", type: "date", defaultValue: iso(e?.joiningDate as Date | null) },
];

export const clientFields = (c?: Record<string, unknown> | null): FieldDef[] => [
  { name: "fullName", label: "Full name", required: true, defaultValue: s(c?.fullName) },
  { name: "company", label: "Company", defaultValue: s(c?.company) },
  { name: "phone", label: "Phone (WhatsApp)", type: "tel", defaultValue: s(c?.phone) },
  { name: "email", label: "Email", type: "email", defaultValue: s(c?.email) },
  { name: "address", label: "Address", defaultValue: s(c?.address), wide: true },
  { name: "city", label: "City", defaultValue: s(c?.city) },
  { name: "country", label: "Country", defaultValue: s(c?.country) || "Pakistan" },
  { name: "status", label: "Status", type: "select", defaultValue: s(c?.status) || "ACTIVE", options: [{ value: "ACTIVE", label: "Active" }, { value: "PROSPECT", label: "Prospect" }, { value: "INACTIVE", label: "Inactive" }] },
  { name: "notes", label: "Notes", type: "textarea", defaultValue: s(c?.notes) },
];

export const projectFields = (clients: { id: string; fullName: string; code: string }[], p?: Record<string, unknown> | null): FieldDef[] => [
  { name: "name", label: "Project name", required: true, defaultValue: s(p?.name), wide: true },
  { name: "clientId", label: "Client", type: "select", defaultValue: s(p?.clientId), options: [{ value: "", label: "— none —" }, ...clients.map((c) => ({ value: c.id, label: `${c.code} · ${c.fullName}` }))] },
  { name: "siteLocation", label: "Site location", defaultValue: s(p?.siteLocation) },
  { name: "contractValue", label: "Contract value (PKR)", defaultValue: s(p?.contractValue) || "0", hint: "e.g. 12500000" },
  { name: "budget", label: "Budget (PKR)", defaultValue: s(p?.budget) || "0" },
  { name: "startDate", label: "Start date", type: "date", defaultValue: iso(p?.startDate as Date | null) },
  { name: "expectedEnd", label: "Expected completion", type: "date", defaultValue: iso(p?.expectedEnd as Date | null) },
  { name: "managerName", label: "Project manager", defaultValue: s(p?.managerName) },
  { name: "status", label: "Status", type: "select", defaultValue: s(p?.status) || "PLANNING", options: ["PLANNING", "ACTIVE", "ON_HOLD", "COMPLETED", "CANCELLED"].map((v) => ({ value: v, label: v.replace("_", " ") })) },
  { name: "baselinePct", label: "Current progress % (opening value)", type: "number", defaultValue: s(p?.baselinePct) || "0", hint: "Used only until milestones exist; afterwards progress comes from approved milestones." },
];
