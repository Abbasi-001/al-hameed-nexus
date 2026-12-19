import { mutation } from "@/server/http";
import { updateReport } from "@/server/feedback";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return mutation(req, async ({ user, body }) => {
    const r = await updateReport(user, id, body);
    return { ok: true, status: r.status };
  });
}
