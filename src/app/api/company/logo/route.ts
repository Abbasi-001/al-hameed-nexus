import { NextResponse } from "next/server";
import { assertSameOrigin, assertUploadSize, requireUser, route } from "@/server/http";
import { getCompany, setCompanyLogo } from "@/server/company";
import { detectImage, MIME, readStored } from "@/lib/storage";

export const dynamic = "force-dynamic";

/** Any signed-in user may see the company logo (it is branding); the file itself stays outside the web root. */
export async function GET() {
  try {
    await requireUser();
    const c = await getCompany();
    if (!c?.logoPath) return new NextResponse(null, { status: 404 });
    const bytes = await readStored(c.logoPath);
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
    const file = (await req.formData()).get("logo");
    if (!(file instanceof File)) return { ok: false, error: "No file" };
    await setCompanyLogo(user, new Uint8Array(await file.arrayBuffer()));
    return { ok: true };
  })();
}
