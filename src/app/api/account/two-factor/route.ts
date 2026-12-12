import { z } from "zod";
import { mutation } from "@/server/http";
import { setTwoFactor } from "@/server/auth-email";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return mutation(req, async ({ user, body }) => {
    const v = z.object({ enabled: z.boolean(), currentPassword: z.string().min(1).max(200) }).parse(body);
    await setTwoFactor(user.id, v.enabled, v.currentPassword);
    return { ok: true };
  });
}