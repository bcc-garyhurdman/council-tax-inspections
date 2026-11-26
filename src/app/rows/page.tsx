import Link from "next/link";
import { Suspense } from "react";
import { requireUser } from "@/lib/session";
import { ROW_FILTERS, countRows, listRows, type RowFilter } from "@/lib/rows";
import { RowsTable } from "./rows-table";
import { LookupAllButton } from "./lookup-all-button";

export const metadata = { title: "Property rows – Council Tax" };

export default function RowsPage({ searchParams }: PageProps<"/rows">) {
  return (
    <Suspense fallback={<p className="muted">Loading rows…</p>}>
      <Rows searchParams={searchParams} />
    </Suspense>
  );
}

async function Rows({ searchParams }: { searchParams: PageProps<"/rows">["searchParams"] }) {
  await requireUser(["council_tax"]);
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim() : "";
  const filter: RowFilter =
    ROW_FILTERS.find((f) => f.value === params.filter)?.value ?? "all";
  const missingLlpg = params.llpg === "missing";

  const rows = listRows({ filter, search: q || undefined, missingLlpg });
  const counts = countRows();

  const href = (f: RowFilter) => {
    const p = new URLSearchParams();
    if (f !== "all") p.set("filter", f);
    if (q) p.set("q", q);
    if (missingLlpg) p.set("llpg", "missing");
    const s = p.toString();
    return s ? `/rows?${s}` : "/rows";
  };

  return (
    <>
      <div className="page-heading">
        <h1>Property rows</h1>
        <LookupAllButton missing={counts.missingLlpg} />
      </div>

      {counts.missingLlpg > 0 && (
        <div className="alert alert-warn" role="status">
          <p>
            <strong>{counts.missingLlpg}</strong> {counts.missingLlpg === 1 ? "row has" : "rows have"} no
            LLPG reference. Rows highlighted below need checking – enter the LLPG yourself or correct
            the address and look it up again.
          </p>
        </div>
      )}

      <nav className="tabs" aria-label="Filter rows by status">
        {ROW_FILTERS.map((f) => (
          <Link
            key={f.value}
            href={href(f.value)}
            className={f.value === filter ? "tab tab-active" : "tab"}
            aria-current={f.value === filter ? "page" : undefined}
          >
            {f.label} <span className="count">{counts[f.value]}</span>
          </Link>
        ))}
      </nav>

      <form className="filters" role="search">
        {filter !== "all" && <input type="hidden" name="filter" value={filter} />}
        <div className="field">
          <label htmlFor="q">Search</label>
          <input id="q" name="q" defaultValue={q} placeholder="Reference, post code, address, LLPG, name…" />
        </div>
        <div className="field">
          <label className="check-inline">
            <input type="checkbox" name="llpg" value="missing" defaultChecked={missingLlpg} /> Missing LLPG only
          </label>
        </div>
        <button type="submit" className="button button-secondary">
          Apply
        </button>
      </form>

      <RowsTable rows={rows} />
    </>
  );
}
