import { requireUser } from "@/server/http";
import { myNotifications } from "@/server/notifications";
import { NotificationList } from "@/components/notification-list";

export const dynamic = "force-dynamic";

export default async function NotificationsPage() {
  const user = await requireUser();
  const { rows, unread } = await myNotifications(user);
  return (
    <div className="fade-in mx-auto max-w-3xl space-y-5">
      <header><h1 className="text-2xl font-semibold tracking-tight">Notifications</h1><p className="text-sm text-muted">Employee task updates, daily reports and registrations.</p></header>
      <div className="card p-5"><NotificationList rows={rows} unread={unread} /></div>
    </div>
  );
}