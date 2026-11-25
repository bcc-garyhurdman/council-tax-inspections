import "server-only";
import { getDb, transaction } from "./db";
import {
  BANDS,
  MAX_PROPERTIES,
  type Band,
  type FieldErrors,
  type PropertyRow,
  type SharedDetails,
  type YesNo,
} from "./inspection";

export type SubmissionStatus = "received" | "processed";

export type SubmissionSummary = {
  id: number;
  reference: string;
  submittedAt: string;
  submittedBy: string;
  inspectorName: string;
  buildingName: string;
  streetReference: string;
  postcode: string;
  propertyStartDate: string;
  propertyCount: number;
  status: SubmissionStatus;
};

export type SubmissionDetail = SubmissionSummary & {
  submittedById: number;
  processedBy: string | null;
  processedAt: string | null;
  shared: SharedDetails;
  properties: (PropertyRow & { lineNo: number })[];
};

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

const UK_POSTCODE = /^[A-Z]{1,2}[0-9][A-Z0-9]? ?[0-9][A-Z]{2}$/;
const MAX_TEXT = 2000;

function text(value: unknown, max = 200): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function yesNo(value: unknown): YesNo | null {
  return value === "Y" || value === "N" ? value : null;
}

/**
 * LLPG reference is optional: it often isn't known at the time of inspection.
 * Treat "not known" style entries as blank rather than rejecting them.
 */
const NOT_KNOWN = /^(tbc|tba|tbd|unknown|not known|n\/?a|none|-+|\?+)$/i;
function optionalLlpg(value: string): string {
  return NOT_KNOWN.test(value) ? "" : value;
}

export function normalisePostcode(raw: string): string {
  const compact = raw.toUpperCase().replace(/\s+/g, "");
  return compact.length > 3 ? `${compact.slice(0, -3)} ${compact.slice(-3)}` : compact;
}

export function parseSubmission(formData: FormData):
  | { ok: true; shared: SharedDetails; properties: PropertyRow[] }
  | { ok: false; errors: FieldErrors } {
  const errors: FieldErrors = {};
  const get = (name: string, max?: number) => text(formData.get(name), max);

  const shared: SharedDetails = {
    streetReference: get("streetReference"),
    buildingName: get("buildingName"),
    postcode: normalisePostcode(get("postcode")),
    propertyStartDate: get("propertyStartDate"),
    controlAdminUnit: get("controlAdminUnit"),
    planningReference: get("planningReference"),
    inspectorName: get("inspectorName"),
    barToBeIssued: yesNo(formData.get("barToBeIssued")) ?? "N",
    barText: get("barText", MAX_TEXT),
    rbisNotes: get("rbisNotes", MAX_TEXT),
    rbisPropertyNotes: get("rbisPropertyNotes", MAX_TEXT),
  };

  if (!shared.postcode) errors.postcode = "Enter a post code";
  else if (!UK_POSTCODE.test(shared.postcode)) errors.postcode = "Enter a valid UK post code";

  if (!/^\d{4}-\d{2}-\d{2}$/.test(shared.propertyStartDate) ||
      Number.isNaN(Date.parse(shared.propertyStartDate))) {
    errors.propertyStartDate = "Enter a valid property start date";
  }
  if (!shared.inspectorName) errors.inspectorName = "Enter the inspector's name";
  if (!yesNo(formData.get("barToBeIssued"))) errors.barToBeIssued = "Select whether a BAR is to be issued";
  if (shared.barToBeIssued === "Y" && !shared.barText) {
    errors.barText = "Enter the text to be added on the BAR";
  }

  let rawRows: unknown;
  try {
    rawRows = JSON.parse(String(formData.get("properties") ?? "[]"));
  } catch {
    rawRows = [];
  }
  const rows = Array.isArray(rawRows) ? rawRows : [];

  if (rows.length === 0) errors.properties = "Add at least one property";
  if (rows.length > MAX_PROPERTIES) errors.properties = `A submission can include up to ${MAX_PROPERTIES} properties`;

  const properties: PropertyRow[] = rows.slice(0, MAX_PROPERTIES).map((raw: Record<string, unknown>, i) => {
    const row: PropertyRow = {
      buildingNumber: text(raw?.buildingNumber, 50),
      subBuilding: text(raw?.subBuilding, 100),
      llpgReference: optionalLlpg(text(raw?.llpgReference, 20)),
      liabilityPartyPin: text(raw?.liabilityPartyPin, 50),
      liablePartyNames: text(raw?.liablePartyNames, 500),
      propertyOccupied: yesNo(raw?.propertyOccupied) ?? "N",
      voidCharge: yesNo(raw?.voidCharge) ?? "N",
      provisionalBand: (BANDS as readonly string[]).includes(raw?.provisionalBand as string)
        ? (raw.provisionalBand as Band)
        : "A",
    };
    if (!row.buildingNumber && !row.subBuilding && !shared.buildingName) {
      errors[`properties.${i}.buildingNumber`] =
        "Enter a building number or sub building (or a building name above)";
    }
    if (row.llpgReference && !/^\d{1,12}$/.test(row.llpgReference)) {
      errors[`properties.${i}.llpgReference`] = "LLPG reference (UPRN) should be numbers only, up to 12 digits – or leave it blank if not known";
    }
    return row;
  });

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, shared, properties };
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

export function createSubmission(
  userId: number,
  shared: SharedDetails,
  properties: PropertyRow[],
): { id: number; reference: string } {
  return transaction((db) => {
    const result = db
      .prepare(
        `INSERT INTO submissions (
           submitted_by, street_reference, building_name, postcode, property_start_date,
           control_admin_unit, planning_reference, inspector_name, bar_to_be_issued,
           bar_text, rbis_notes, rbis_property_notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        userId,
        shared.streetReference,
        shared.buildingName,
        shared.postcode,
        shared.propertyStartDate,
        shared.controlAdminUnit,
        shared.planningReference,
        shared.inspectorName,
        shared.barToBeIssued,
        shared.barText,
        shared.rbisNotes,
        shared.rbisPropertyNotes,
      );
    const id = Number(result.lastInsertRowid);
    const reference = `INS-${new Date().getFullYear()}-${String(id).padStart(6, "0")}`;
    db.prepare("UPDATE submissions SET reference = ? WHERE id = ?").run(reference, id);

    const insertProperty = db.prepare(
      `INSERT INTO submission_properties (
         submission_id, line_no, building_number, sub_building, llpg_reference,
         liability_party_pin, liable_party_names, property_occupied, void_charge, provisional_band)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    properties.forEach((p, i) =>
      insertProperty.run(
        id,
        i + 1,
        p.buildingNumber,
        p.subBuilding,
        p.llpgReference,
        p.liabilityPartyPin,
        p.liablePartyNames,
        p.propertyOccupied,
        p.voidCharge,
        p.provisionalBand,
      ),
    );
    return { id, reference };
  });
}

type SummaryRow = {
  id: number;
  reference: string;
  submitted_at: string;
  submitted_by_name: string;
  inspector_name: string;
  building_name: string;
  street_reference: string;
  postcode: string;
  property_start_date: string;
  property_count: number;
  status: SubmissionStatus;
};

function toSummary(r: SummaryRow): SubmissionSummary {
  return {
    id: r.id,
    reference: r.reference,
    submittedAt: r.submitted_at,
    submittedBy: r.submitted_by_name,
    inspectorName: r.inspector_name,
    buildingName: r.building_name ?? "",
    streetReference: r.street_reference ?? "",
    postcode: r.postcode,
    propertyStartDate: r.property_start_date,
    propertyCount: r.property_count,
    status: r.status,
  };
}

const SUMMARY_SELECT = `
  SELECT s.id, s.reference, s.submitted_at, u.full_name AS submitted_by_name, s.inspector_name,
         s.building_name, s.street_reference, s.postcode, s.property_start_date, s.status,
         (SELECT COUNT(*) FROM submission_properties p WHERE p.submission_id = s.id) AS property_count
    FROM submissions s JOIN users u ON u.id = s.submitted_by`;

export function listSubmissions(filter: {
  submittedBy?: number;
  status?: SubmissionStatus;
  search?: string;
}): SubmissionSummary[] {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (filter.submittedBy !== undefined) {
    where.push("s.submitted_by = ?");
    params.push(filter.submittedBy);
  }
  if (filter.status) {
    where.push("s.status = ?");
    params.push(filter.status);
  }
  if (filter.search) {
    const like = `%${filter.search.replace(/[%_]/g, "")}%`;
    where.push(
      `(s.reference LIKE ? OR s.postcode LIKE ? OR s.building_name LIKE ? OR s.street_reference LIKE ?
        OR s.inspector_name LIKE ? OR s.planning_reference LIKE ?)`,
    );
    params.push(like, like, like, like, like, like);
  }
  const sql = `${SUMMARY_SELECT} ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
               ORDER BY s.submitted_at DESC, s.id DESC LIMIT 500`;
  return (getDb().prepare(sql).all(...params) as SummaryRow[]).map(toSummary);
}

export function getSubmission(id: number): SubmissionDetail | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT s.*, u.full_name AS submitted_by_name, pu.full_name AS processed_by_name,
              (SELECT COUNT(*) FROM submission_properties p WHERE p.submission_id = s.id) AS property_count
         FROM submissions s
         JOIN users u ON u.id = s.submitted_by
         LEFT JOIN users pu ON pu.id = s.processed_by
        WHERE s.id = ?`,
    )
    .get(id) as (SummaryRow & Record<string, string | number | null>) | undefined;
  if (!row) return null;

  const properties = db
    .prepare("SELECT * FROM submission_properties WHERE submission_id = ? ORDER BY line_no")
    .all(id) as Record<string, string | number>[];

  return {
    ...toSummary(row),
    submittedById: Number(row.submitted_by),
    processedBy: (row.processed_by_name as string | null) ?? null,
    processedAt: (row.processed_at as string | null) ?? null,
    shared: {
      streetReference: String(row.street_reference ?? ""),
      buildingName: String(row.building_name ?? ""),
      postcode: String(row.postcode),
      propertyStartDate: String(row.property_start_date),
      controlAdminUnit: String(row.control_admin_unit ?? ""),
      planningReference: String(row.planning_reference ?? ""),
      inspectorName: String(row.inspector_name),
      barToBeIssued: row.bar_to_be_issued as YesNo,
      barText: String(row.bar_text ?? ""),
      rbisNotes: String(row.rbis_notes ?? ""),
      rbisPropertyNotes: String(row.rbis_property_notes ?? ""),
    },
    properties: properties.map((p) => ({
      lineNo: Number(p.line_no),
      buildingNumber: String(p.building_number ?? ""),
      subBuilding: String(p.sub_building ?? ""),
      llpgReference: String(p.llpg_reference ?? ""),
      liabilityPartyPin: String(p.liability_party_pin ?? ""),
      liablePartyNames: String(p.liable_party_names ?? ""),
      propertyOccupied: p.property_occupied as YesNo,
      voidCharge: p.void_charge as YesNo,
      provisionalBand: p.provisional_band as Band,
    })),
  };
}

export function setSubmissionStatus(id: number, status: SubmissionStatus, userId: number) {
  if (status === "processed") {
    getDb()
      .prepare(
        "UPDATE submissions SET status = 'processed', processed_by = ?, processed_at = datetime('now') WHERE id = ?",
      )
      .run(userId, id);
  } else {
    getDb()
      .prepare(
        "UPDATE submissions SET status = 'received', processed_by = NULL, processed_at = NULL WHERE id = ?",
      )
      .run(id);
  }
}
