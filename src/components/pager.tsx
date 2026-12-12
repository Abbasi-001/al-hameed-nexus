import Link from "next/link";

/** Server-side pagination links that preserve the current query string. */
export function Pager({ base, params, page, pages }: { base: string; params: Record<string, string | undefined>; page: number; pages: number }) {
  if (pages <= 1) return null;
  const href = (p: number) => {
    const sp = new URLSearchParams(Object.entries({ ...params, page: String(p) }).filter(([, v]) => v) as [string, string][]);
    return `${base}?${sp}`;
  };
  return (
    <nav className="flex items-center justify-between pt-4 text-sm" aria-label="Pagination">
      <span className="text-muted">Page {page} of {pages}</span>
      <span className="flex gap-2">
        {page > 1 && <Link className="rounded-lg border border-line px-3 py-1.5 hover:bg-bg-warm" href={href(page - 1)}>Previous</Link>}
        {page < pages && <Link className="rounded-lg border border-line px-3 py-1.5 hover:bg-bg-warm" href={href(page + 1)}>Next</Link>}
      </span>
    </nav>
  );
}
