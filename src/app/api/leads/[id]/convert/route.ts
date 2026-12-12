import { mutation } from "@/server/http";
import { convertLead } from "@/server/leads";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return mutation(req, async ({ user }) => {
    const c = await convertLead(user, id);
    return { ok: true, redirect: `/dashboard/clients/${c.id}` };
  });
}