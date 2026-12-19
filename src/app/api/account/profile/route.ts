import { mutation } from "@/server/http";
import { updateMyProfile } from "@/server/profile";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return mutation(req, async ({ user, body }) => {
    const r = await updateMyProfile(user, body);
    return { ok: true, ...r };
  });
}
