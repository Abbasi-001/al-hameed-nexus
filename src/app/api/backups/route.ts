import { mutation } from "@/server/http";
import { runBackup } from "@/server/backup-admin";

export const dynamic = "force-dynamic";
export const maxDuration = 300 // the most the hosting plan allows; a backup of this size takes seconds;

export async function POST(req: Request) {
  return mutation(req, async ({ user }) => {
    const r = await runBackup(user);
    return { ok: true, name: r.name, bytes: r.bytes };
  });
}
