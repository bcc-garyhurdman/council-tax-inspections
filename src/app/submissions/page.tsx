import Link from "next/link";
import { Suspense } from "react";
import { requireUser } from "@/lib/session";
import { listSubmissions, type SubmissionStatus } from "@/lib/submissions";
import { StatusTag, formatDate, formatDateTime } from "../ui";

export const metadata = { title: "Inspection returns – Council Tax" };

type SearchParams = PageProps<"/submissions">["searchParams"];

export default function SubmissionsPage({ searchParams }: PageProps<"/submissions">) {
  return (
    <Suspense fallback={<p className="muted">Loading returns…</p>}>
      <Submissions searchParams={searchParams} />
    </Suspense>
  );
}

async function Submissions({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser();
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim() : "";
  const status: SubmissionStatus | undefined =
    params.status === "received" || params.status === "processed" ? params.status : undefined;

  const isTeam = user.role === "council_tax";
  const submissions = listSubmissions({
    submittedBy: isTeam ? undefined : user.id,
    status,
    search: q || undefined,
  });

  const exportQuery = new URLSearchParams();
  if (status) exportQuery.set("status", status);
  if (q) exportQuery.set("q", q);

  return (
    <>
      <div className="page-heading">
        <h1>{isTeam ? "Inspection returns" : "My returns"}</h1>
        {user.role === "inspector" && (
          <Link href="/submit" className="button">
            New return
          </Link>
        )}
      </div>

      <form className="filters" role="search">
        <div className="field">
          <label htmlFor="q">Search</label>
          <input id="q" name="q" defaultValue={q} placeholder="Reference, post code, building, inspector…" />
        </div>
        <div className="field">
          <label htmlFor="status">Status</label>
          <select id="status" name="status" defaultValue={status ?? ""}>
            <option value="">All</option>
            <option value="received">Awaiting processing</option>
            <option value="processed">Processed</option>
          </select>
        </div>
        <button type="submit" className="button button-secondary">
          Filter
        </button>
        {isTeam && (
          <a className="button button-secondary push-right" href={`/api/export?${exportQuery}`}>
            Export CSV
          </a>
        )}
      </form>

      {submissions.length === 0 ? (
        <p className="empty">No returns found.</p>
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Reference</th>
                <th scope="col">Submitted</th>
                {isTeam && <th scope="col">Inspector</th>}
                <th scope="col">Location</th>
                <th scope="col">Post code</th>
                <th scope="col">Start date</th>
                <th scope="col" className="num">Properties</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {submissions.map((s) => (
                <tr key={s.id}>
                  <td>
                    <Link href={`/submissions/${s.id}`}>{s.reference}</Link>
                  </td>
                  <td>{formatDateTime(s.submittedAt)}</td>
                  {isTeam && <td>{s.inspectorName}</td>}
                  <td>{[s.buildingName, s.streetReference].filter(Boolean).join(" · ") || "—"}</td>
                  <td className="nowrap">{s.postcode}</td>
                  <td className="nowrap">{formatDate(s.propertyStartDate)}</td>
                  <td className="num">{s.propertyCount}</td>
                  <td>
                    <StatusTag status={s.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
