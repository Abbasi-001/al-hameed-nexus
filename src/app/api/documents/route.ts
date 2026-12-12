import { assertSameOrigin, assertUploadSize, requireUser, route } from "@/server/http";
import { uploadDocument } from "@/server/documents";

export const dynamic = "force-dynamic";

/** multipart/form-data: file + title/category/projectId/clientId/entryId. */
export async function POST(req: Request) {
  return route(async () => {
    await assertSameOrigin();
    const user = await requireUser("documents.manage");
    assertUploadSize(req);
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose a file" };
    const meta = Object.fromEntries([...form.entries()].filter(([k, v]) => k !== "file" && typeof v === "string"));
    const doc = await uploadDocument(user, new Uint8Array(await file.arrayBuffer()), file.name, meta);
    return { ok: true, id: doc.id };
  })();
}
