import { NextResponse } from "next/server";
import { requireUser } from "@/server/http";
import { exportClientsCsv } from "@/server/clients";
import { ForbiddenError } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const user = await requireUser();
    const url = new URL(req.url);
    const csv = await exportClientsCsv(user, { q: url.searchParams.get("q") ?? undefined, status: url.searchParams.get("status") ?? undefined });
    return new NextResponse(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="clients.csv"', "cache-control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof ForbiddenError ? "Forbidden" : "Not signed in" }, { status: e instanceof ForbiddenError ? 403 : 401 });
  }
}
