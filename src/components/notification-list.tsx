import Link from "next/link";
import { ActionButton } from "@/components/action-button";
import { stampPkt } from "@/lib/datetime";

type Row = { id: string; title: string; body: string | null; link: string | null; readAt: Date | null; createdAt: Date };

export function NotificationList({ rows, unread }: { rows: Row[]; unread: number }) {
  return (
    <section aria-label="Notifications">
      <div className="mb-2 flex items-center justify-between gap-3">
        <p className="text-sm text-muted">{unread} unread</p>
        {unread > 0 && <ActionButton endpoint="/api/notifications/read">Mark all read</ActionButton>}
      </div>
      {rows.length === 0 ? <p className="text-sm text-muted">Nothing yet.</p> : (
        <ul className="divide-y divide-line">
          {rows.map((n) => (
            <li key={n.id} className="py-2.5 text-sm">
              <p className={n.readAt ? "text-muted" : "font-medium"}>{n.link ? <Link href={n.link} className="hover:text-accent-ink">{n.title}</Link> : n.title}</p>
              {n.body && <p className="text-xs text-muted">{n.body}</p>}
              <p className="text-xs text-muted">{stampPkt(n.createdAt)}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}