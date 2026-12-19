import { currentUser } from "@/server/http";
import { myReports } from "@/server/feedback";
import { ReportBox } from "@/components/report-box";

/** Shown at the bottom of every employee page. Nothing for anyone else. */
export async function ReportFooter() {
  const user = await currentUser();
  if (!user || user.role !== "EMPLOYEE") return null;
  const rows = await myReports(user);
  return <ReportBox reports={rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }))} />;
}
