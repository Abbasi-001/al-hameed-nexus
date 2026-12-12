import { mutation } from "@/server/http";
import { submitWorksheet } from "@/server/tasks";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return mutation(req, async ({ user, body }) => {
    await submitWorksheet(user, body);
    return { ok: true, redirect: "/portal" };
  });
}
