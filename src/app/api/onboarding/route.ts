import { mutation } from "@/server/http";
import { setStepStatus, type StepStatus } from "@/server/onboarding";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return mutation(req, async ({ user, body }) => {
    await setStepStatus(user, String(body.key), String(body.status) as StepStatus);
    return { ok: true };
  });
}
