import { mutation } from "@/server/http";
import { setSalaryPaid } from "@/server/salary";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return mutation(req, async ({ user, body }) => setSalaryPaid(user, body));
}
