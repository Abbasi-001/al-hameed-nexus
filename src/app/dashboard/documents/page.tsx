import Link from "next/link";
import { FileText, Download } from "lucide-react";
import { requireUser } from "@/server/http";
import { CATEGORIES, listDocuments } from "@/server/documents";
import { db } from "@/lib/db";
import { cn } from "@/lib/cn";
import { DocumentUpload } from "@/components/document-upload";
import { ActionButton } from "@/components/action-button";
import { Empty } from "@/components/ui";

export const dynamic = "force-dynamic";

type SP = { category?: string; projectId?: string; clientId?: string; entryId?: string; q?: string };
const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser("documents.manage");
  const sp = await searchParams;
  const [docs, projects, clients] = await Promise.all([
    listDocuments(user, sp),
    db.project.findMany({ orderBy: { code: "asc" }, select: { id: true, code: true, name: true }, take: 500 }),
    db.client.findMany({ orderBy: { code: "asc" }, select: { id: true, code: true, fullName: true }, take: 500 }),
  ]);
  const gallery = sp.category === "PHOTO";
  const qs = (o: Partial<SP>) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries({ ...sp, ...o })) if (v) p.set(k, v); return `/dashboard/documents?${p}`; };
  const input = "h-10 rounded-xl border border-line bg-white px-3 text-sm outline-none focus:border-accent";

  return (
    <div className="fade-in mx-auto max-w-6xl space-y-6">
      <header><h1 className="text-2xl font-semibold tracking-tight">Documents &amp; gallery</h1><p className="text-sm text-muted">Private storage. Files are checked by content, fingerprinted (SHA-256) and only downloadable by signed-in administrators.</p></header>

      <nav aria-label="Document categories" className="flex flex-wrap gap-1 rounded-xl border border-line bg-white p-1 text-sm">
        <Link href={qs({ category: undefined })} className={cn("rounded-lg px-3 py-1.5", !sp.category ? "bg-accent-ink text-white" : "text-muted hover:text-ink")}>All</Link>
        {CATEGORIES.map((c) => <Link key={c} href={qs({ category: c })} className={cn("rounded-lg px-3 py-1.5", sp.category === c ? "bg-accent-ink text-white" : "text-muted hover:text-ink")}>{c === "PHOTO" ? "Gallery" : c[0] + c.slice(1).toLowerCase()}</Link>)}
      </nav>

      <form className="flex flex-wrap gap-2" role="search">
        {sp.category && <input type="hidden" name="category" value={sp.category} />}
        <input name="q" aria-label="Search" defaultValue={sp.q} placeholder="Search title or file name…" className={`${input} min-w-56 flex-1`} />
        <select name="projectId" defaultValue={sp.projectId ?? ""} className={input}><option value="">All projects</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}</select>
        <select name="clientId" defaultValue={sp.clientId ?? ""} className={input}><option value="">All clients</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.code} · {c.fullName}</option>)}</select>
        <button className="h-10 rounded-xl border border-line bg-white px-4 text-sm hover:bg-bg-warm">Filter</button>
      </form>

      {docs.length === 0 ? <div className="card p-5"><Empty title="No files found">Upload your first document below.</Empty></div> : gallery ? (
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {docs.map((d) => (
            <figure key={d.id} className="card overflow-hidden">
              <a href={`/api/documents/${d.id}?inline=1`} target="_blank" rel="noopener noreferrer">
                {d.mime.startsWith("image/") ? <img src={`/api/documents/${d.id}?inline=1`} alt={d.title} loading="lazy" className="aspect-square w-full object-cover" /> : <div className="grid aspect-square place-items-center bg-bg-warm"><FileText className="text-muted" /></div>}
              </a>
              <figcaption className="space-y-1 p-3 text-xs"><p className="truncate font-medium">{d.title}</p><p className="truncate text-muted">{d.project?.code ?? "No project"} · {d.createdAt.toISOString().slice(0, 10)}{d.sharedWithClient ? " · shared" : ""}</p>{(d.client || d.project) && <ActionButton endpoint={`/api/documents/${d.id}`} method="PATCH" body={{ shared: !d.sharedWithClient }} confirm={d.sharedWithClient ? undefined : "Share this file with the client? They will be able to download it from their portal."}>{d.sharedWithClient ? "Unshare" : "Share with client"}</ActionButton>}<ActionButton endpoint={`/api/documents/${d.id}`} method="DELETE" confirm="Remove this file from the library? (A record is kept for audit.)">Remove</ActionButton></figcaption>
            </figure>
          ))}
        </section>
      ) : (
        <section className="card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-muted"><tr><th scope="col" className="p-4">Title</th><th scope="col" className="p-4">Category</th><th scope="col" className="p-4">Linked to</th><th scope="col" className="p-4">Size</th><th scope="col" className="p-4">Uploaded</th><th scope="col" className="relative p-4"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.id} className="border-b border-line last:border-0">
                  <td className="p-4"><div className="font-medium">{d.title}</div><div className="text-xs text-muted">{d.originalName}</div></td>
                  <td className="p-4">{d.category[0] + d.category.slice(1).toLowerCase()}</td>
                  <td className="p-4 text-muted">{[d.project && `${d.project.code}`, d.client && d.client.code, d.entry && d.entry.txId].filter(Boolean).join(" · ") || "—"}</td>
                  <td className="p-4 whitespace-nowrap text-muted">{kb(d.size)}</td>
                  <td className="p-4 whitespace-nowrap text-muted">{d.createdAt.toISOString().slice(0, 10)}</td>
                  <td className="p-4"><div className="flex items-center justify-end gap-2"><a href={`/api/documents/${d.id}`} className="inline-flex h-8 items-center gap-1 rounded-xl px-3 text-xs hover:bg-bg-warm"><Download size={14} /> Download</a>{(d.client || d.project) && <ActionButton endpoint={`/api/documents/${d.id}`} method="PATCH" body={{ shared: !d.sharedWithClient }} confirm={d.sharedWithClient ? undefined : "Share this file with the client? They will be able to download it from their portal."}>{d.sharedWithClient ? "Unshare" : "Share with client"}</ActionButton>}<ActionButton endpoint={`/api/documents/${d.id}`} method="DELETE" confirm="Remove this file from the library? (A record is kept for audit.)">Remove</ActionButton></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="card p-5"><h2 className="mb-4 text-sm font-semibold">Upload</h2>
        <DocumentUpload projects={projects.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }))} clients={clients.map((c) => ({ value: c.id, label: `${c.code} · ${c.fullName}` }))} defaults={{ projectId: sp.projectId, clientId: sp.clientId, entryId: sp.entryId, category: sp.category }} />
      </section>
    </div>
  );
}
