import { NextResponse } from "next/server";
import { requireUser } from "@/server/http";
import { readStored } from "@/lib/storage";
import { chatFile } from "@/server/chat";

export const dynamic = "force-dynamic";

/** Chat attachments are private: only signed-in chat users can open them. Images show inline; everything else downloads. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const user = await requireUser();
    const f = await chatFile(user, id);
    const bytes = await readStored(f.path);
    const inline = f.mime.startsWith("image/");
    const asciiName = f.name.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        "content-type": f.mime,
        "content-disposition": `${inline ? "inline" : "attachment"}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(f.name)}`,
        "cache-control": "private, max-age=300",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
      },
    });
  } catch {
    return new NextResponse(null, { status: 404 });
  }
}
