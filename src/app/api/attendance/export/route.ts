import { NextResponse } from "next/server";
import { HttpError, requireUser } from "@/server/http";
import { exportMonthCsv } from "@/server/attendance";
import { ForbiddenError } from "@/lib/rbac";
import { MONTH_RE, todayPkt } from "@/lib/datetime";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const month = new URL(req.url).searchParams.get("month") ?? todayPkt().slice(0, 7);
  if (!MONTH_RE.test(month)) return NextResponse.json({ error: "Use YYYY-MM" }, { status: 400 });
  try {
    const user = await requireUser("attendance.manage");
    const csv = await exportMonthCsv(user, month);
    return new NextResponse(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="attendance-${month}.csv"`, "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof ForbiddenError) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("attendance export failed", e instanceof Error ? e.message : "unknown");
    return NextResponse.json({ error: "The export could not be created." }, { status: 500 });
  }
}
