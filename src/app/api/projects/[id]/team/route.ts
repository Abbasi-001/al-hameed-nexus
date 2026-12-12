import { mutation } from "@/server/http";
import { assignEmployee, unassignEmployee } from "@/server/projects";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return mutation(req, async ({ user, body }) => {
    await assignEmployee(user, id, String(body.employeeId ?? ""), body.role);
    return { ok: true };
  });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return mutation(req, async ({ user, body }) => {
    await unassignEmployee(user, id, String(body.employeeId ?? ""));
    return { ok: true };
  });
}
