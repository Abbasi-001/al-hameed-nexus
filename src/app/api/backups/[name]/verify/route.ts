import { mutation } from "@/server/http";
import { checkBackup } from "@/server/backup-admin";

export const dynamic = "force-dynamic";
export const maxDuration = 600;

/** Decrypts and checks every checksum of a backup WITHOUT restoring anything. */
export async function POST(req: Request, ctx: { params: Promise<{ name: string }> }) {
  const { name } = await ctx.params;
  return mutation(req, async ({ user }) => checkBackup(user, name));
}
