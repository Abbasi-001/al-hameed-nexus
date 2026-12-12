import { cn } from "@/lib/cn";

const STYLE: Record<string, string> = {
  POSTED: "bg-green-50 text-ok",
  PENDING_APPROVAL: "bg-amber-50 text-amber-700",
  REJECTED: "bg-red-50 text-danger",
};
const LABEL: Record<string, string> = { POSTED: "Posted", PENDING_APPROVAL: "Pending approval", REJECTED: "Rejected" };

export function StatusBadge({ status }: { status: string }) {
  return <span className={cn("inline-block rounded-full px-2.5 py-1 text-xs font-medium", STYLE[status] ?? "bg-bg-warm text-muted")}>{LABEL[status] ?? status}</span>;
}
