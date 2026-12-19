import { assertSameOrigin, requireUser, route } from "@/server/http";
import { deleteMessage } from "@/server/chat";

export const dynamic = "force-dynamic";

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return route(async () => {
    await assertSameOrigin();
    const user = await requireUser();
    await deleteMessage(user, id);
    return { ok: true };
  })();
}
