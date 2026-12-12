import { mutation } from "@/server/http";
import { setEmployeeGrants } from "@/server/employee-access";

export const dynamic = "force-dynamic";

export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return mutation(req, async ({ user, body }) => {
    await setEmployeeGrants(user, id, body.permissions);
    return { ok: true };
  });
}
