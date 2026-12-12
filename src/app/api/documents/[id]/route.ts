import { NextResponse } from "next/server";
import { mutation, requireUser } from "@/server/http";
import { deleteDocument, DocumentError, openDocument, openSharedDocument, setDocumentShared } from "@/server/documents";
import { ForbiddenError } from "@/lib/rbac";

export const dynamic = "force-dynamic";

/** Authorised download. Images may be shown inline (?inline=1); everything else is forced to download. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const user = await requireUser();
    const { doc, bytes } = user.role === "CLIENT" ? await openSharedDocument(user, id) : await openDocument(user, id);
    const inline = new URL(req.url).searchParams.get("inline") === "1" && doc.mime.startsWith("image/");
    const filename = encodeURIComponent(doc.originalName);
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        "content-type": doc.mime,
        "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${filename}`,
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox",
        "cache-control": "private, no-store",
      },
    });
  } catch (e) {
    if (e instanceof ForbiddenError) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (e instanceof DocumentError) return NextResponse.json({ error: e.message }, { status: e.code === "NOT_FOUND" ? 404 : 500 });
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return mutation(req, async ({ user, body }) => {
    await setDocumentShared(user, id, body.shared === true);
    return { ok: true };
  });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return mutation(req, async ({ user }) => {
    await deleteDocument(user, id);
    return { ok: true };
  });
}
