import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "@/lib/session";
import { getSubmission } from "@/lib/submissions";
import { SHARED_LABELS, PROPERTY_LABELS, type SharedDetails } from "@/lib/inspection";
import { updateSubmissionStatus } from "../../actions";
import { StatusTag, formatDate, formatDateTime, yesNo } from "../../ui";

export default function SubmissionPage(props: PageProps<"/submissions/[id]">) {
  return (
    <Suspense fallback={<p className="muted">Loading return…</p>}>
      <Submission {...props} />
    </Suspense>
  );
}

async function Submission({ params, searchParams }: PageProps<"/submissions/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const { created } = await searchParams;

  const submission = /^\d+$/.test(id) ? getSubmission(Number(id)) : null;
  // Inspectors may only see their own returns.
  if (!submission || (user.role === "inspector" && submission.submittedById !== user.id)) {
    notFound();
  }
  const { shared, properties } = submission;
  const isTeam = user.role === "council_tax";

  const sharedRows: [keyof SharedDetails, string][] = [
    ["streetReference", shared.streetReference],
    ["buildingName", shared.buildingName],
    ["postcode", shared.postcode],
    ["propertyStartDate", formatDate(shared.propertyStartDate)],
    ["controlAdminUnit", shared.controlAdminUnit],
    ["planningReference", shared.planningReference],
    ["inspectorName", shared.inspectorName],
  ];

  return (
    <>
      {created && (
        <div className="alert alert-success" role="status">
          <h2>Return submitted</h2>
          <p>
            Your reference is <strong>{submission.reference}</strong>. The Council Tax team will
            process it.
          </p>
        </div>
      )}

      <p>
        <Link href="/submissions">← Back to returns</Link>
      </p>

      <div className="page-heading">
        <div>
          <span className="caption">Inspection return</span>
          <h1>{submission.reference}</h1>
        </div>
        <StatusTag status={submission.status} />
      </div>

      <p className="muted">
        Submitted {formatDateTime(submission.submittedAt)} by {submission.submittedBy}
        {submission.processedAt && (
          <>
            {" "}· Processed {formatDateTime(submission.processedAt)} by {submission.processedBy}
          </>
        )}
      </p>

      {isTeam && (
        <div className="action-bar">
          <form action={updateSubmissionStatus}>
            <input type="hidden" name="id" value={submission.id} />
            {submission.status === "received" ? (
              <button className="button" name="status" value="processed">
                Mark as processed
              </button>
            ) : (
              <button className="button button-secondary" name="status" value="received">
                Reopen
              </button>
            )}
          </form>
          <a className="button button-secondary" href={`/api/export?id=${submission.id}`}>
            Export CSV
          </a>
        </div>
      )}

      <section className="panel">
        <h2>Property details</h2>
        <dl className="summary-list">
          {sharedRows.map(([key, value]) => (
            <div key={key}>
              <dt>{SHARED_LABELS[key]}</dt>
              <dd>{value || <span className="muted">Not provided</span>}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="panel">
        <h2>
          Properties <span className="count">{properties.length}</span>
        </h2>
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">{PROPERTY_LABELS.buildingNumber}</th>
                <th scope="col">{PROPERTY_LABELS.subBuilding}</th>
                <th scope="col">{PROPERTY_LABELS.llpgReference}</th>
                <th scope="col">{PROPERTY_LABELS.liabilityPartyPin}</th>
                <th scope="col">{PROPERTY_LABELS.liablePartyNames}</th>
                <th scope="col">Occupied</th>
                <th scope="col">Void charge</th>
                <th scope="col">Band</th>
              </tr>
            </thead>
            <tbody>
              {properties.map((p) => (
                <tr key={p.lineNo}>
                  <td className="muted">{p.lineNo}</td>
                  <td>{p.buildingNumber}</td>
                  <td>{p.subBuilding}</td>
                  <td className="mono">{p.llpgReference || <span className="muted">Not known</span>}</td>
                  <td className="mono">{p.liabilityPartyPin}</td>
                  <td>{p.liablePartyNames}</td>
                  <td>{yesNo(p.propertyOccupied)}</td>
                  <td>{yesNo(p.voidCharge)}</td>
                  <td>
                    <span className="band">{p.provisionalBand}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <h2>Billing Authority Report and RBIS notes</h2>
        <dl className="summary-list">
          <div>
            <dt>{SHARED_LABELS.barToBeIssued}</dt>
            <dd>{yesNo(shared.barToBeIssued)}</dd>
          </div>
          {shared.barToBeIssued === "Y" && (
            <div>
              <dt>{SHARED_LABELS.barText}</dt>
              <dd className="prewrap">{shared.barText}</dd>
            </div>
          )}
          <div>
            <dt>{SHARED_LABELS.rbisNotes}</dt>
            <dd className="prewrap">{shared.rbisNotes || <span className="muted">None</span>}</dd>
          </div>
          <div>
            <dt>{SHARED_LABELS.rbisPropertyNotes}</dt>
            <dd className="prewrap">
              {shared.rbisPropertyNotes || <span className="muted">None</span>}
            </dd>
          </div>
        </dl>
      </section>
    </>
  );
}
