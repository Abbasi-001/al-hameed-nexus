import { mutation } from "@/server/http";
import { markMyNotificationsRead } from "@/server/notifications";

export const dynamic = "force-dynamic";

/** Marks only the caller's own notices as read. */
export async function POST(req: Request) {
  return mutation(req, async ({ user }) => ({ ok: true, count: await markMyNotificationsRead(user) }));
}