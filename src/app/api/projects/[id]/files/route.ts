import { assertSameOrigin, assertUploadSize, requireUser, route } from "@/server/http";
import { uploadProjectFile } from "@/server/employee-access";

export const dynamic = "force-dynamic";

/** Employee upload to an assigned project (needs the documents.upload.project grant). multipart "file". */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return route(async () => {
    await assertSameOrigin();
    const user = await requireUser();
    assertUploadSize(req);
    const file = (await req.formData()).get("file");
    if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose a file" };
    const doc = await uploadProjectFile(user, id, new Uint8Array(await file.arrayBuffer()), file.name);
    return { ok: true, id: doc.id };
  })();
}
