import type { FieldDef } from "@/components/data-form";

type MaterialLike = { name?: string; unit?: string; category?: string | null; reorderMilli?: number; notes?: string | null; active?: boolean };

export function materialFields(m: MaterialLike = {}, withActive = false): FieldDef[] {
  return [
    { name: "name", label: "Material", required: true, defaultValue: m.name },
    { name: "unit", label: "Unit", required: true, hint: "bag, ton, cft, piece, meter…", defaultValue: m.unit },
    { name: "category", label: "Category", hint: "Cement, steel, finishing…", defaultValue: m.category },
    { name: "reorderLevel", label: "Reorder level", hint: "Warn when stock falls to this quantity (optional)", defaultValue: m.reorderMilli ? String(m.reorderMilli / 1000) : "" },
    { name: "notes", label: "Notes", type: "textarea", defaultValue: m.notes },
    ...(withActive ? [{ name: "active", label: "Status", type: "select" as const, defaultValue: m.active === false ? "false" : "true", options: [{ value: "true", label: "Active" }, { value: "false", label: "Inactive (hidden, no movements)" }] }] : []),
  ];
}