import { mutation } from "@/server/http";
import { checkBackup } from "@/server/backup-admin";

export const dynamic = "force-dynamic";
export const maxDuration = 300 // the most the hosting plan allows; a backup of this size takes seconds;

/** Decrypts and checks every checksum of a backup WITHOUT restoring anything. */
export async function POST(req: Request, ctx: { params: Promise<{ name: string }> }) {
  const { name } = await ctx.params;
  return mutation(req, async ({ user }) => checkBackup(user, name));
}
