import { getCurrentUser } from "@/lib/session";
import { getSubmission, listSubmissions, type SubmissionDetail } from "@/lib/submissions";
import { PROPERTY_LABELS, SHARED_LABELS } from "@/lib/inspection";

/** CSV export for the Council Tax team: one row per property, with the shared details repeated. */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorised", { status: 401 });
  if (user.role !== "council_tax") return new Response("Forbidden", { status: 403 });

  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  const status = url.searchParams.get("status");
  const q = url.searchParams.get("q") ?? undefined;

  let submissions: SubmissionDetail[];
  if (id) {
    const one = /^\d+$/.test(id) ? getSubmission(Number(id)) : null;
    if (!one) return new Response("Not found", { status: 404 });
    submissions = [one];
  } else {
    submissions = listSubmissions({
      status: status === "received" || status === "processed" ? status : undefined,
      search: q,
    })
      .map((s) => getSubmission(s.id))
      .filter((s): s is SubmissionDetail => s !== null);
  }

  const header = [
    "Reference",
    "Submitted at (UTC)",
    "Status",
    "Line",
    SHARED_LABELS.streetReference,
    SHARED_LABELS.buildingName,
    PROPERTY_LABELS.buildingNumber,
    PROPERTY_LABELS.subBuilding,
    SHARED_LABELS.postcode,
    PROPERTY_LABELS.llpgReference,
    SHARED_LABELS.propertyStartDate,
    SHARED_LABELS.controlAdminUnit,
    PROPERTY_LABELS.liabilityPartyPin,
    PROPERTY_LABELS.liablePartyNames,
    PROPERTY_LABELS.propertyOccupied,
    PROPERTY_LABELS.voidCharge,
    PROPERTY_LABELS.provisionalBand,
    SHARED_LABELS.rbisNotes,
    SHARED_LABELS.barToBeIssued,
    SHARED_LABELS.barText,
    SHARED_LABELS.planningReference,
    SHARED_LABELS.inspectorName,
    SHARED_LABELS.rbisPropertyNotes,
  ];

  const lines = [header];
  for (const s of submissions) {
    for (const p of s.properties) {
      lines.push([
        s.reference,
        s.submittedAt,
        s.status,
        String(p.lineNo),
        s.shared.streetReference,
        s.shared.buildingName,
        p.buildingNumber,
        p.subBuilding,
        s.shared.postcode,
        p.llpgReference,
        s.shared.propertyStartDate,
        s.shared.controlAdminUnit,
        p.liabilityPartyPin,
        p.liablePartyNames,
        p.propertyOccupied,
        p.voidCharge,
        p.provisionalBand,
        s.shared.rbisNotes,
        s.shared.barToBeIssued,
        s.shared.barText,
        s.shared.planningReference,
        s.shared.inspectorName,
        s.shared.rbisPropertyNotes,
      ]);
    }
  }

  const csv = "﻿" + lines.map((cols) => cols.map(csvCell).join(",")).join("\r\n");
  const filename = id ? `${submissions[0].reference}.csv` : `inspection-returns-${new Date().toISOString().slice(0, 10)}.csv`;
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}

function csvCell(value: string) {
  // Neutralise spreadsheet formula injection, then quote.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}
