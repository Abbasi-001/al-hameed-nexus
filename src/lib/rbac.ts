import type { Role } from "@/generated/prisma/client";

/** Deny-by-default permission matrix. Checked server-side on every sensitive request. */
export const PERMISSIONS = [
  "dashboard.view",
  "company.manage",
  "users.manage",
  "employees.manage",
  "audit.view",
  "database.manage",
  "backups.manage",
  "ai.configure",
  "ai.use",
  "crm.view",
  "crm.manage",
  "sales.view",
  "sales.manage",
  "projects.view",
  "projects.manage",
  "finance.view",
  "finance.enter",
  "finance.approve",
  "finance.reverse",
  "tasks.view.own",
  "tasks.manage",
  "documents.manage",
  "worksheets.submit.own",
  "worksheets.review",
  "inventory.manage",
  "site.view",
  "site.post.own",
  "reports.view",
  "portal.view.own",
  "documents.upload.project",
  "finance.enter.own",
  "attendance.mark.own",
  "attendance.manage",
  "salary.manage",
  "salary.view.own",
  "recognition.manage",
  "progress.view",
  "verification.request.own",
  "verification.manage",
  "chat.use",
  "chat.moderate",
  "feedback.submit.own",
  "feedback.manage",
  "profile.edit.own",
] as const;

/**
 * The ONLY permissions an administrator can grant to an individual employee (anything else is rejected server-side).
 * Money, approvals, admin and user management can never be granted this way.
 */
export const GRANTABLE_TO_EMPLOYEE = [
  { key: "documents.upload.project", label: "Upload documents to assigned projects", hint: "Drawings, photos, files — only on projects they are assigned to; they can open only their own uploads." },
  { key: "finance.enter.own", label: "Record income/expense entries (Accountant)", hint: "They can submit entries and see only their own entries. Every entry stays PENDING until an administrator approves it; they never see balances, reports or other people's entries." },
] as const satisfies readonly { key: (typeof PERMISSIONS)[number]; label: string; hint: string }[];

export type Permission = (typeof PERMISSIONS)[number];

const MATRIX: Record<Role, readonly Permission[]> = {
  SUPER_ADMIN: PERMISSIONS,
  // Employees never get projects.view (it exposes contract value, budget and profit). They see only their own assigned tasks.
  EMPLOYEE: ["tasks.view.own", "worksheets.submit.own", "portal.view.own", "site.post.own", "attendance.mark.own", "salary.view.own", "verification.request.own", "chat.use", "feedback.submit.own", "profile.edit.own"],
  CLIENT: ["portal.view.own", "verification.request.own"],
};

export function can(role: Role, permission: Permission, extra: readonly Permission[] = []): boolean {
  return MATRIX[role].includes(permission) || extra.includes(permission);
}

export class ForbiddenError extends Error {
  constructor(message = "Forbidden") {
    super(message);
    this.name = "ForbiddenError";
  }
}

export function assertCan(role: Role, permission: Permission): void {
  if (!can(role, permission)) throw new ForbiddenError(`Missing permission: ${permission}`);
}

/**
 * Separation of duties: the person who entered a financial entry may not approve it.
 */
export function assertCanApprove(role: Role, enteredById: string, approverId: string): void {
  assertCan(role, "finance.approve");
  if (enteredById === approverId) throw new ForbiddenError("Entry and approval must be done by different users");
}
