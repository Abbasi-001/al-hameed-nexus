import { mutation } from "@/server/http";
import { setTwoFactorPolicy } from "@/server/auth-email";

export const dynamic = "force-dynamic";

export async function PUT(req: Request) {
  return mutation(req, async ({ user, body }) => ({ ok: true, ...(await setTwoFactorPolicy(user, body)) }));
}