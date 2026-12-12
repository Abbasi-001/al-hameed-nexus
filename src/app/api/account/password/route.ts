import { z } from "zod";
import { clearSessionCookie, mutation } from "@/server/http";
import { changePassword } from "@/server/auth";

export const dynamic = "force-dynamic";

const schema = z.object({ current: z.string().min(1).max(200), next: z.string().min(1).max(200), confirm: z.string().max(200) }).refine((v) => v.next === v.confirm, { message: "The new passwords do not match" });

export async function POST(req: Request) {
  return mutation(
    req,
    async ({ user, body }) => {
      const v = schema.parse(body);
      await changePassword(user.id, v.current, v.next);
      await clearSessionCookie(); // every session was revoked; sign in again with the new password
      return { ok: true, redirect: "/login" };
    },
    { allowPasswordChange: true },
  );
}
