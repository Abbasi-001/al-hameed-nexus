import { NextResponse } from "next/server";
import { requireUser } from "@/server/http";
import { openOwnProjectFile } from "@/server/employee-access";
import { ForbiddenError } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string; docId: string }> }) {
  const { id, docId } = await ctx.params;
  try {
    const user = await requireUser();
    const { doc, bytes } = await openOwnProjectFile(user, id, docId);
    const inline = new URL(req.url).searchParams.get("inline") === "1" && doc.mime.startsWith("image/");
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        "content-type": doc.mime,
        "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(doc.originalName)}`,
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox",
        "cache-control": "private, no-store",
      },
    });
  } catch (e) {
    if (e instanceof ForbiddenError) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const k = e as { name?: string; code?: string; message?: string };
    if (k.name === "WorkError") return NextResponse.json({ error: k.message }, { status: k.code === "NOT_FOUND" ? 404 : 500 });
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }
}
