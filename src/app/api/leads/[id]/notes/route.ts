import { mutation } from "@/server/http";
import { addLeadNote } from "@/server/leads";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return mutation(req, async ({ user, body }) => {
    await addLeadNote(user, id, String(body.text ?? ""));
    return { ok: true };
  });
}