import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/server/http";
import { employeeFor, myTasks, myWorksheets } from "@/server/tasks";
import { myNotifications } from "@/server/notifications";
import { NotificationList } from "@/components/notification-list";
import { hasGrant, myProjects } from "@/server/employee-access";
import { ProjectUpload } from "@/components/project-upload";
import { AuthShell } from "@/components/auth-shell";
import { DataForm } from "@/components/data-form";
import { ActionButton } from "@/components/action-button";
import { SignOutButton } from "@/components/sign-out-button";
import { Empty } from "@/components/ui";
import { myUpdates, postableProjects } from "@/server/site-updates";
import { SiteUpdateForm } from "@/components/site-update-form";
import { KIND_LABEL } from "@/lib/site-kinds";
import { myAttendance } from "@/server/attendance";
import { mySalary } from "@/server/salary";
import { PortalAttendance, PortalSalary } from "@/components/portal-attendance";
import { todayPkt } from "@/lib/datetime";
import { PortalTabs, parsePortalTab } from "@/components/portal-tabs";
import { AttendanceDonut, SalaryDonut } from "@/components/donut-chart";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { RecognitionCard } from "@/components/recognition-card";
import { VerifiedBadge } from "@/components/verified-badge";
import { latestWinner } from "@/server/recognition";
import { ChatPanel } from "@/components/chat-panel";
import { PortalProfile } from "@/components/portal-profile";
import { ReportFooter } from "@/components/report-footer";
import { Avatar, avatarVersion } from "@/components/avatar";
import { db as avatarDb } from "@/lib/db";

export const dynamic = "force-dynamic";

const BADGE: Record<string, string> = { TODO: "bg-bg-warm text-muted", IN_PROGRESS: "bg-amber-50 text-amber-700", BLOCKED: "bg-red-50 text-danger", DONE: "bg-green-50 text-ok", SUBMITTED: "bg-amber-50 text-amber-700", APPROVED: "bg-green-50 text-ok", RETURNED: "bg-red-50 text-danger" };

export default async function Portal({ searchParams }: { searchParams: Promise<{ tab?: string; room?: string }> }) {
  const sp = await searchParams;
  const tab = parsePortalTab(sp.tab);
  const room = sp.room === "admin" ? "admin" : "team";
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/account/password"); // temporary password: nothing else until it is changed
  if (user.role === "SUPER_ADMIN") redirect("/dashboard");

  // NEXUS has exactly two portals (Admin, Employee). There is no external-customer portal.
  if (user.role !== "EMPLOYEE") {
    return (
      <AuthShell title="Access denied" subtitle="This account type has no portal.">
        <p className="text-sm text-muted">Please contact your administrator.</p>
        <div className="mt-4"><SignOutButton /></div>
      </AuthShell>
    );
  }

  const emp = await employeeFor(user);
  if (!emp) {
    return (
      <AuthShell title={`Hello, ${user.name}`} subtitle="Employee portal">
        <p className="text-sm text-muted">No active employee profile is linked to this login. Please contact your administrator.</p>
        <div className="mt-4"><SignOutButton /></div>
      </AuthShell>
    );
  }

  const [site, siteProjects, attendance, salary] = await Promise.all([myUpdates(user), postableProjects(user), myAttendance(user), mySalary(user)]);
  const [tasks, sheets, projects, notes] = await Promise.all([
    myTasks(user),
    myWorksheets(user),
    myProjects(user), // only projects this employee is assigned to; no money fields
    myNotifications(user), // own notices only
  ]);
  const canUpload = await hasGrant(user, "documents.upload.project");
  const canFinance = await hasGrant(user, "finance.enter.own");
  const today = new Date().toISOString().slice(0, 10);
  const winner = await latestWinner(user);
  const open = tasks.filter((t) => t.status !== "DONE");
  const count = (s: "PRESENT" | "ABSENT" | "LEAVE", waiting = false) => attendance.filter((r) => r.status === s && (s !== "LEAVE" || (r.leaveDecision === "PENDING") === waiting)).length;
  const paidMonths = salary.filter((m) => m.paid).length;

  return (
    <main id="main" tabIndex={-1} className="outline-none fade-in mx-auto max-w-3xl space-y-8 p-4 sm:p-8">
      <header className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-3"><Avatar name={user.name} version={avatarVersion((await avatarDb.user.findUnique({ where: { id: user.id }, select: { avatarPath: true } }))?.avatarPath)} size={56} /><div><p className="text-xs uppercase tracking-widest text-accent-ink">Al-Hameed Nexus · Employee portal</p><h1 className="mt-1 flex items-center gap-2 text-2xl font-semibold tracking-tight">Hello, {user.name}{(await avatarDb.user.findUnique({ where: { id: user.id }, select: { verifiedAt: true } }))?.verifiedAt && <VerifiedBadge size={22} />}</h1><p className="text-sm text-muted">{emp.code}{emp.position ? ` · ${emp.position}` : ""}</p></div></div>
        <div className="flex flex-col items-end gap-2"><SignOutButton /><Link href="/account/security" className="text-xs font-medium text-accent-ink hover:underline">Account security</Link><ThemeSwitcher className="w-44" /></div>
      </header>

      <PortalTabs active={tab} />

      {tab === "chat" && (
        <div className="space-y-3">
          <nav aria-label="Chat rooms" className="flex gap-2">
            <Link href="/portal?tab=chat" aria-current={room !== "admin" ? "page" : undefined} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${room !== "admin" ? "bg-accent-ink text-white" : "border border-line hover:bg-bg-warm"}`}>Team room</Link>
            <Link href="/portal?tab=chat&room=admin" aria-current={room === "admin" ? "page" : undefined} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${room === "admin" ? "bg-accent-ink text-white" : "border border-line hover:bg-bg-warm"}`}>Talk to admin</Link>
          </nav>
          {room === "admin"
            ? <ChatPanel key="admin" thread={user.id} canModerate={false} title="Talk to the administrator" subtitle="Private: only you and the administrators can read this." />
            : <ChatPanel key="team" canModerate={false} />}
        </div>
      )}

      {tab === "profile" && <PortalProfile user={user} />}

      {tab === "attendance" && (
        <>
          <section className="card p-5"><AttendanceDonut title="My attendance, last 60 days" present={count("PRESENT")} absent={count("ABSENT")} leave={count("LEAVE")} waiting={count("LEAVE", true)} /></section>
          <PortalAttendance today={todayPkt()} rows={attendance} />
        </>
      )}

      {tab === "salary" && (
        <>
          <section className="card p-5"><SalaryDonut title={`Salary paid, last ${salary.length} months`} paid={paidMonths} total={salary.length} /></section>
          <PortalSalary months={salary} />
        </>
      )}

      {tab === "overview" && (
        <>
          {winner && <RecognitionCard winner={winner} />}

      {canFinance && <Link href="/portal/finance" className="card block p-4 text-sm font-medium hover:border-accent">Finance entries → record income / expenses (needs admin approval)</Link>}

      {notes.rows.length > 0 && <section className="card p-5"><h2 className="mb-2 text-sm font-semibold">Notifications</h2><NotificationList rows={notes.rows.slice(0, 8)} unread={notes.unread} /></section>}

      <section className="card p-5">
        <h2 className="mb-3 text-sm font-semibold">My tasks ({open.length} open)</h2>
        {tasks.length === 0 ? <Empty title="No tasks assigned">Your administrator will assign work here.</Empty> : (
          <ul className="divide-y divide-line">
            {tasks.map((t) => (
              <li key={t.id} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium"><Link href={`/portal/tasks/${t.id}`} className="hover:text-accent-ink">{t.title}</Link> <span className="text-xs font-normal text-muted">{t.progressPct}%</span>{t.priority === "HIGH" && <span className="ml-2 text-xs text-danger">High priority</span>}</p>
                  <p className="text-xs text-muted">{[t.project ? `${t.project.code} · ${t.project.name}` : null, t.dueDate ? `Due ${t.dueDate.toISOString().slice(0, 10)}` : null].filter(Boolean).join(" · ") || "—"}</p>
                  {t.description && <p className="mt-1 whitespace-pre-wrap text-muted">{t.description}</p>}
                </div>
                <div className="flex items-center gap-2">
                  <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${BADGE[t.status]}`}>{t.status.replace("_", " ")}</span>
                  {t.status === "TODO" && <ActionButton endpoint={`/api/tasks/${t.id}`} method="PATCH" body={{ status: "IN_PROGRESS" }}>Start</ActionButton>}
                  {t.status === "IN_PROGRESS" && <><ActionButton variant="primary" endpoint={`/api/tasks/${t.id}`} method="PATCH" body={{ status: "DONE" }}>Done</ActionButton><ActionButton endpoint={`/api/tasks/${t.id}`} method="PATCH" body={{ status: "BLOCKED" }}>Blocked</ActionButton></>}
                  {t.status === "BLOCKED" && <ActionButton endpoint={`/api/tasks/${t.id}`} method="PATCH" body={{ status: "IN_PROGRESS" }}>Resume</ActionButton>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card p-5">
        <h2 className="mb-3 text-sm font-semibold">My projects ({projects.length})</h2>
        {projects.length === 0 ? <Empty title="No projects assigned">Your administrator will assign you to projects.</Empty> : (
          <ul className="divide-y divide-line text-sm">
            {projects.map((p) => (
              <li key={p.id} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{p.code} · {p.name}</span><span className="text-xs text-muted">{p.status}{p.myRole ? ` · your role: ${p.myRole}` : ""}</span></div>
                <p className="text-xs text-muted">{[p.siteLocation, p.startDate ? `Start ${p.startDate.toISOString().slice(0, 10)}` : null, p.expectedEnd ? `Due ${p.expectedEnd.toISOString().slice(0, 10)}` : null].filter(Boolean).join(" · ") || "—"}</p>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-bg-warm" aria-label={`Project progress ${p.progressPct}%`}><div className="h-full bg-accent" style={{ width: `${p.progressPct}%` }} /></div>
                <p className="mt-1 text-xs text-muted">Project progress {p.progressPct}%{p.milestones.length ? ` · milestones: ${p.milestones.map((m) => `${m.title} (${m.status === "APPROVED" ? "done" : "planned"})`).join(", ")}` : ""}</p>
                {p.documents.length > 0 && <p className="mt-1 text-xs">My uploads: {p.documents.map((d, i) => <span key={d.id}>{i > 0 && ", "}<a className="text-accent-ink underline" href={`/api/projects/${p.id}/files/${d.id}`}>{d.originalName}</a></span>)}</p>}
                {canUpload && <ProjectUpload projectId={p.id} />}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card p-5">
        <h2 className="mb-1 text-sm font-semibold">Site update</h2>
        <p className="mb-4 text-xs text-muted">Tell the office what is happening on your site. Only projects you are assigned to appear here.</p>
        <SiteUpdateForm projects={siteProjects.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }))} />
        {site.length > 0 && (
          <ul className="mt-4 divide-y divide-line text-sm">
            {site.slice(0, 5).map((s) => <li key={s.id} className="py-2"><span className="text-xs text-muted">{s.project.code} · {KIND_LABEL[s.kind]} · {s.createdAt.toISOString().slice(0, 10)}</span><p className="whitespace-pre-wrap">{s.body}</p></li>)}
          </ul>
        )}
      </section>

      <section className="card p-5">
        <h2 className="mb-1 text-sm font-semibold">Daily worksheet</h2>
        <p className="mb-4 text-xs text-muted">One report per day. Submitting again for the same day replaces it until your administrator approves it.</p>
        <DataForm
          endpoint="/api/worksheets"
          submit="Submit report"
          fields={[
            { name: "date", label: "Date", type: "date", defaultValue: today, required: true },
            { name: "hours", label: "Hours worked", required: true, hint: "e.g. 8 or 7.5" },
            { name: "projectId", label: "Project (optional)", type: "select", wide: true, options: [{ value: "", label: "— none —" }, ...projects.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }))] },
            { name: "summary", label: "What did you do today?", type: "textarea", required: true },
          ]}
        />
      </section>

      <section className="card p-5">
        <h2 className="mb-3 text-sm font-semibold">My recent reports</h2>
        {sheets.length === 0 ? <Empty title="No reports yet" /> : (
          <ul className="divide-y divide-line text-sm">
            {sheets.map((w) => (
              <li key={w.id} className="py-3">
                <div className="flex items-center justify-between gap-3"><span className="font-medium">{w.date.toISOString().slice(0, 10)} · {w.hours.toString()} h{w.project ? ` · ${w.project.code}` : ""}</span><span className={`rounded-full px-2.5 py-1 text-xs font-medium ${BADGE[w.status]}`}>{w.status}</span></div>
                <p className="mt-1 whitespace-pre-wrap text-muted">{w.summary}</p>
                {w.reviewNote && <p className="mt-1 text-xs text-danger">Administrator note: {w.reviewNote}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
        </>
      )}
      <ReportFooter />
    </main>
  );
}
