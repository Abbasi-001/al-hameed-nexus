import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { requireUser } from "@/server/http";
import { backupPath, recordBackupDownload } from "@/server/backup-admin";
import { BackupError } from "@/server/backup";
import { ForbiddenError } from "@/lib/rbac";
import fs from "node:fs/promises";

export const dynamic = "force-dynamic";

/** Download an encrypted backup (useless without the encryption key). Name is validated against our own pattern. */
export async function GET(_req: Request, ctx: { params: Promise<{ name: string }> }) {
  const { name } = await ctx.params;
  try {
    const user = await requireUser("backups.manage");
    const file = backupPath(name);
    const st = await fs.stat(file).catch(() => null);
    if (!st) return NextResponse.json({ error: "Not found" }, { status: 404 });
    await recordBackupDownload(user, name);
    return new NextResponse(Readable.toWeb(createReadStream(file)) as ReadableStream, {
      headers: { "content-type": "application/octet-stream", "content-length": String(st.size), "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store", "x-content-type-options": "nosniff" },
    });
  } catch (e) {
    if (e instanceof ForbiddenError) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (e instanceof BackupError) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }
}
