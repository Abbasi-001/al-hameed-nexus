import { mutation } from "@/server/http";
import { resetPasswordByAdmin } from "@/server/auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return mutation(req, async ({ user }) => ({ ok: true, ...(await resetPasswordByAdmin(user, id)) }));
}
