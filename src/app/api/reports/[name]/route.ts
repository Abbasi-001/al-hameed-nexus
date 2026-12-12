import { NextResponse } from "next/server";
import { HttpError, requireUser } from "@/server/http";
import { EXPORT_FORMATS, exportReport, parseRange, REPORTS, type ExportFormat, type ReportName } from "@/server/reports";
import { ForbiddenError } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ name: string }> }) {
  const { name } = await ctx.params;
  if (!(REPORTS as readonly string[]).includes(name)) return NextResponse.json({ error: "Unknown report" }, { status: 404 });
  const sp = new URL(req.url).searchParams;
  const format = (sp.get("format") ?? "csv") as ExportFormat;
  if (!EXPORT_FORMATS.includes(format)) return NextResponse.json({ error: "Unknown format" }, { status: 400 });
  try {
    const user = await requireUser();
    const out = await exportReport(user, name as ReportName, parseRange(sp.get("from") ?? undefined, sp.get("to") ?? undefined), format);
    return new NextResponse(out.body as BodyInit, { headers: { "content-type": out.mime, "content-disposition": `attachment; filename="${name}.${out.ext}"`, "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof ForbiddenError) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("report export failed", name, format, e instanceof Error ? e.message : "unknown");
    return NextResponse.json({ error: "The report could not be created. Try again or check the server log." }, { status: 500 });
  }
}