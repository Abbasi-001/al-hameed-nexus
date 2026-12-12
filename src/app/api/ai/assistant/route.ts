import { mutation } from "@/server/http";
import { askAssistant } from "@/server/assistant";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  return mutation(req, async ({ user, body }) => ({ ok: true, ...(await askAssistant(user, body)) }));
}