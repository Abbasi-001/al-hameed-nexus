import { NextResponse } from "next/server";
import { requireUser } from "@/server/http";
import { detectImage, MIME, readStored } from "@/lib/storage";
import { winnerPhotoPath } from "@/server/recognition";

export const dynamic = "force-dynamic";

/** Only a month's Employee of the Month picture is served here, and only to employees and administrators. */
export async function GET(req: Request) {
  try {
    const user = await requireUser();
    const month = new URL(req.url).searchParams.get("month") ?? "";
    const rel = await winnerPhotoPath(user, month);
    if (!rel) return new NextResponse(null, { status: 404 });
    const bytes = await readStored(rel);
    const kind = detectImage(bytes);
    if (!kind) return new NextResponse(null, { status: 404 });
    return new NextResponse(new Uint8Array(bytes), { headers: { "content-type": MIME[kind], "cache-control": "private, max-age=300", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'" } });
  } catch {
    return new NextResponse(null, { status: 403 });
  }
}
