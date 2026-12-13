import { mutation } from "@/server/http";
import { runBackup } from "@/server/backup-admin";

export const dynamic = "force-dynamic";
export const maxDuration = 600;

export async function POST(req: Request) {
  return mutation(req, async ({ user }) => {
    const r = await runBackup(user);
    return { ok: true, name: r.name, bytes: r.bytes };
  });
}
