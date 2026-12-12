import { HttpError, mutation } from "@/server/http";
import { createProjectFromQuotation, decideQuotation, sendQuotation } from "@/server/quotations";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string; action: string }> }) {
  const { id, action } = await ctx.params;
  return mutation(req, async ({ user }) => {
    switch (action) {
      case "send": await sendQuotation(user, id); return { ok: true };
      case "accept": await decideQuotation(user, id, "ACCEPTED"); return { ok: true };
      case "reject": await decideQuotation(user, id, "REJECTED"); return { ok: true };
      case "expire": await decideQuotation(user, id, "EXPIRED"); return { ok: true };
      case "project": { const p = await createProjectFromQuotation(user, id); return { ok: true, redirect: `/dashboard/projects/${p.id}` }; }
      default: throw new HttpError(404, "Unknown action");
    }
  });
}