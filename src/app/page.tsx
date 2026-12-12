import { redirect } from "next/navigation";
import { isInitialized } from "@/server/setup";
import { currentUser } from "@/server/http";

export const dynamic = "force-dynamic";

export default async function Home() {
  if (!(await isInitialized())) redirect("/setup");
  const user = await currentUser();
  if (!user) redirect("/login");
  redirect(user.role === "SUPER_ADMIN" ? "/dashboard" : "/portal");
}
