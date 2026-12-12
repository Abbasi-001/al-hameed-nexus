import { mutation } from "@/server/http";
import { addClientNote } from "@/server/clients";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return mutation(req, async ({ user, body }) => {
    await addClientNote(user, id, String(body.text ?? ""));
    return { ok: true };
  });
}
