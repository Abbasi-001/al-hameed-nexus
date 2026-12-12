import { mutation } from "@/server/http";
import { decideRegistration } from "@/server/registrations";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return mutation(req, async ({ user, body }) => {
    if (body.decision !== "APPROVE" && body.decision !== "REJECT") throw Object.assign(new Error("Invalid decision"), { name: "AuthError", code: "INVALID_INPUT" });
    return decideRegistration(user, id, body.decision);
  });
}
