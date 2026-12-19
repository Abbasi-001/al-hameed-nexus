import { NextResponse } from "next/server";
import { assertSameOrigin, assertUploadSize, requireUser, route } from "@/server/http";
import { db } from "@/lib/db";
import { detectImage, MIME, readStored } from "@/lib/storage";
import { removeMyAvatar, setMyAvatar } from "@/server/profile";

export const dynamic = "force-dynamic";

/** Only the signed-in user's own picture is ever served; the file itself stays outside the web root. */
export async function GET() {
  try {
    const me = await requireUser();
    const u = await db.user.findUnique({ where: { id: me.id }, select: { avatarPath: true } });
    if (!u?.avatarPath) return new NextResponse(null, { status: 404 });
    const bytes = await readStored(u.avatarPath);
    const kind = detectImage(bytes);
    if (!kind) return new NextResponse(null, { status: 404 });
    return new NextResponse(new Uint8Array(bytes), { headers: { "content-type": MIME[kind], "cache-control": "private, max-age=300", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'" } });
  } catch {
    return new NextResponse(null, { status: 401 });
  }
}

export async function POST(req: Request) {
  return route(async () => {
    await assertSameOrigin();
    const user = await requireUser();
    assertUploadSize(req);
    const file = (await req.formData()).get("avatar");
    if (!(file instanceof File)) return { ok: false, error: "No file" };
    await setMyAvatar(user, new Uint8Array(await file.arrayBuffer()));
    return { ok: true };
  })();
}

export async function DELETE() {
  return route(async () => {
    await assertSameOrigin();
    const user = await requireUser();
    await removeMyAvatar(user);
    return { ok: true };
  })();
}
