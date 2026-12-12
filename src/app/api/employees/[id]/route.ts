import { mutation } from "@/server/http";
import { setEmployeeStatus, updateEmployee } from "@/server/employees";

export const dynamic = "force-dynamic";

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return mutation(req, async ({ user, body }) => {
    if (typeof body.status === "string" && Object.keys(body).length === 1) {
      await setEmployeeStatus(user, id, body.status);
    } else await updateEmployee(user, id, body);
    return { ok: true };
  });
}
