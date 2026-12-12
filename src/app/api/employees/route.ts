import { mutation } from "@/server/http";
import { createEmployee } from "@/server/employees";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return mutation(req, async ({ user, body }) => ({ ok: true, id: (await createEmployee(user, body)).id }));
}
