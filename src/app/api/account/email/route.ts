import { z } from "zod";
import { mutation } from "@/server/http";
import { confirmEmailChange, requestEmailChange } from "@/server/auth-email";

export const dynamic = "force-dynamic";

/** Step 1: current password + new address -> a code is emailed to the NEW address. */
export async function POST(req: Request) {
  return mutation(req, async ({ user, body }) => {
    const v = z.object({ currentPassword: z.string().min(1).max(200), email: z.string().max(200) }).parse(body);
    await requestEmailChange(user.id, v.currentPassword, v.email);
    return { ok: true };
  });
}

/** Step 2: the code from the new inbox. */
export async function PUT(req: Request) {
  return mutation(req, async ({ user, body }) => ({ ok: true, ...(await confirmEmailChange(user.id, String(body.code ?? ""))) }));
}