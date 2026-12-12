import type { FieldDef } from "@/components/data-form";

type LeadLike = { name?: string; company?: string | null; phone?: string | null; email?: string | null; city?: string | null; source?: string | null; interest?: string | null; estimatedValue?: { toString(): string } | null; status?: string; lostReason?: string | null; nextFollowUp?: Date | null; notes?: string | null };

export function leadFields(l: LeadLike = {}): FieldDef[] {
  return [
    { name: "name", label: "Contact name", required: true, defaultValue: l.name },
    { name: "company", label: "Company", defaultValue: l.company },
    { name: "phone", label: "Phone / WhatsApp", type: "tel", defaultValue: l.phone },
    { name: "email", label: "Email", type: "email", defaultValue: l.email },
    { name: "city", label: "City", defaultValue: l.city },
    { name: "source", label: "Source", hint: "Referral, Facebook, walk-in, site board…", defaultValue: l.source },
    { name: "interest", label: "What do they want built?", wide: true, defaultValue: l.interest },
    { name: "estimatedValue", label: "Estimated value (PKR)", hint: "Optional, e.g. 5000000", defaultValue: l.estimatedValue?.toString() ?? "" },
    { name: "nextFollowUp", label: "Next follow-up", type: "date", defaultValue: l.nextFollowUp ? l.nextFollowUp.toISOString().slice(0, 10) : "" },
    {
      name: "status", label: "Stage", type: "select", defaultValue: l.status && l.status !== "WON" ? l.status : "NEW",
      options: [["NEW", "New"], ["CONTACTED", "Contacted"], ["QUALIFIED", "Qualified"], ["QUOTED", "Quoted"], ["LOST", "Lost"]].map(([value, label]) => ({ value: value as string, label: label as string })),
    },
    { name: "lostReason", label: "Reason (only if lost)", defaultValue: l.lostReason },
    { name: "notes", label: "Notes", type: "textarea", defaultValue: l.notes },
  ];
}