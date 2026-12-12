import { mutation } from "@/server/http";
import { reviewWorksheet } from "@/server/tasks";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return mutation(req, async ({ user, body }) => {
    const decision = body.decision === "APPROVED" ? "APPROVED" : "RETURNED";
    await reviewWorksheet(user, id, decision, typeof body.note === "string" ? body.note : typeof body.reason === "string" ? body.reason : undefined);
    return { ok: true };
  });
}
