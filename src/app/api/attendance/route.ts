import { mutation } from "@/server/http";
import { markMyAttendance } from "@/server/attendance";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return mutation(req, async ({ user, body }) => {
    const r = await markMyAttendance(user, body);
    return { ok: true, status: r.status, leaveDecision: r.leaveDecision };
  });
}
