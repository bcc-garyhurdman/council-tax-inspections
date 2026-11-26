import "server-only";
import { getDb, transaction } from "./db";
import { lookupLlpg } from "./os-places";
import { BANDS, type Band, type YesNo } from "./inspection";

export type RowStatus = "incomplete" | "complete" | "submitted";
export type LookupStatus = "none" | "pending" | "found" | "not_found" | "error" | "manual";
export type RowFilter = "all" | RowStatus;

export const ROW_FILTERS: { value: RowFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "incomplete", label: "Incomplete" },
  { value: "complete", label: "Complete" },
  { value: "submitted", label: "Submitted to RBIS" },
];

export type WorkRow = {
  id: number;
  submissionId: number;
  reference: string;
  lineNo: number;
  postcode: string;
  buildingName: string;
  streetReference: string;
  buildingNumber: string;
  subBuilding: string;
  llpgReference: string;
  liabilityPartyPin: string;
  liablePartyNames: string;
  propertyOccupied: YesNo;
  voidCharge: YesNo;
  provisionalBand: Band;
  lookupStatus: LookupStatus;
  lookupNote: string;
  matchedAddress: string;
  usrn: string;
  rowStatus: RowStatus;
  rbisSubmittedAt: string | null;
};

const SELECT = `
  SELECT p.*, s.reference, s.postcode, s.building_name, s.street_reference
    FROM submission_properties p JOIN submissions s ON s.id = p.submission_id`;

function toRow(r: Record<string, string | number | null>): WorkRow {
  return {
    id: Number(r.id),
    submissionId: Number(r.submission_id),
    reference: String(r.reference),
    lineNo: Number(r.line_no),
    postcode: String(r.postcode),
    buildingName: String(r.building_name ?? ""),
    streetReference: String(r.street_reference ?? ""),
    buildingNumber: String(r.building_number ?? ""),
    subBuilding: String(r.sub_building ?? ""),
    llpgReference: String(r.llpg_reference ?? ""),
    liabilityPartyPin: String(r.liability_party_pin ?? ""),
    liablePartyNames: String(r.liable_party_names ?? ""),
    propertyOccupied: r.property_occupied as YesNo,
    voidCharge: r.void_charge as YesNo,
    provisionalBand: r.provisional_band as Band,
    lookupStatus: r.lookup_status as LookupStatus,
    lookupNote: String(r.lookup_note ?? ""),
    matchedAddress: String(r.matched_address ?? ""),
    usrn: String(r.usrn ?? ""),
    rowStatus: r.row_status as RowStatus,
    rbisSubmittedAt: (r.rbis_submitted_at as string | null) ?? null,
  };
}

export function listRows(opts: { filter: RowFilter; search?: string; missingLlpg?: boolean }) {
  const where: string[] = [];
  const params: string[] = [];
  if (opts.filter !== "all") {
    where.push("p.row_status = ?");
    params.push(opts.filter);
  }
  if (opts.missingLlpg) where.push("TRIM(COALESCE(p.llpg_reference, '')) = ''");
  if (opts.search) {
    const like = `%${opts.search.replace(/[%_]/g, "")}%`;
    where.push(
      `(s.reference LIKE ? OR s.postcode LIKE ? OR s.building_name LIKE ? OR s.street_reference LIKE ?
        OR p.building_number LIKE ? OR p.sub_building LIKE ? OR p.llpg_reference LIKE ?
        OR p.liable_party_names LIKE ?)`,
    );
    params.push(like, like, like, like, like, like, like, like);
  }
  const sql = `${SELECT} ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
               ORDER BY s.submitted_at DESC, s.id DESC, p.line_no LIMIT 1000`;
  return (getDb().prepare(sql).all(...params) as Record<string, string | number | null>[]).map(toRow);
}

export function countRows(): Record<RowFilter | "missingLlpg", number> {
  const r = getDb()
    .prepare(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(row_status = 'incomplete'), 0) AS incomplete,
              COALESCE(SUM(row_status = 'complete'), 0) AS complete,
              COALESCE(SUM(row_status = 'submitted'), 0) AS submitted,
              COALESCE(SUM(TRIM(COALESCE(llpg_reference, '')) = '' AND row_status != 'submitted'), 0) AS missing
         FROM submission_properties`,
    )
    .get() as Record<string, number>;
  return {
    all: r.total,
    incomplete: r.incomplete,
    complete: r.complete,
    submitted: r.submitted,
    missingLlpg: r.missing,
  };
}

// ---------------------------------------------------------------------------
// Editing
// ---------------------------------------------------------------------------

export type RowEdit = {
  buildingNumber: string;
  subBuilding: string;
  llpgReference: string;
  liabilityPartyPin: string;
  liablePartyNames: string;
  propertyOccupied: YesNo;
  voidCharge: YesNo;
  provisionalBand: Band;
};

export function validateRowEdit(
  raw: Record<string, unknown>,
): { ok: true; edit: RowEdit } | { ok: false; error: string } {
  const t = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const yn = (v: unknown): YesNo => (v === "Y" ? "Y" : "N");
  const edit: RowEdit = {
    buildingNumber: t(raw.buildingNumber, 50),
    subBuilding: t(raw.subBuilding, 100),
    llpgReference: t(raw.llpgReference, 20),
    liabilityPartyPin: t(raw.liabilityPartyPin, 50),
    liablePartyNames: t(raw.liablePartyNames, 500),
    propertyOccupied: yn(raw.propertyOccupied),
    voidCharge: yn(raw.voidCharge),
    provisionalBand: (BANDS as readonly string[]).includes(raw.provisionalBand as string)
      ? (raw.provisionalBand as Band)
      : "A",
  };
  if (edit.llpgReference && !/^\d{1,12}$/.test(edit.llpgReference)) {
    return { ok: false, error: "LLPG reference (UPRN) must be numbers only, up to 12 digits" };
  }
  return { ok: true, edit };
}

export function updateRow(id: number, edit: RowEdit): boolean {
  return transaction((db) => {
    const cur = db
      .prepare("SELECT llpg_reference, row_status FROM submission_properties WHERE id = ?")
      .get(id) as { llpg_reference: string | null; row_status: RowStatus } | undefined;
    if (!cur) return false;

    const changedLlpg = (cur.llpg_reference ?? "") !== edit.llpgReference;
    // A manual LLPG replaces whatever the lookup said; clearing it returns to "needs LLPG".
    const lookupReset = changedLlpg
      ? `, lookup_status = '${edit.llpgReference ? "manual" : "none"}', lookup_note = NULL, matched_address = NULL, usrn = NULL`
      : "";
    // A complete row that loses its LLPG is no longer complete.
    const demote =
      cur.row_status === "complete" && !edit.llpgReference
        ? ", row_status = 'incomplete', completed_at = NULL"
        : "";

    db.prepare(
      `UPDATE submission_properties SET
         building_number = ?, sub_building = ?, llpg_reference = ?, liability_party_pin = ?,
         liable_party_names = ?, property_occupied = ?, void_charge = ?, provisional_band = ?
         ${lookupReset} ${demote}
       WHERE id = ?`,
    ).run(
      edit.buildingNumber,
      edit.subBuilding,
      edit.llpgReference,
      edit.liabilityPartyPin,
      edit.liablePartyNames,
      edit.propertyOccupied,
      edit.voidCharge,
      edit.provisionalBand,
      id,
    );
    return true;
  });
}

// ---------------------------------------------------------------------------
// Status changes
// ---------------------------------------------------------------------------

/** Mark rows complete (needs an LLPG) or reopen them. Submitted rows are left alone. */
export function markComplete(ids: number[], complete: boolean): { changed: number; skipped: number } {
  if (ids.length === 0) return { changed: 0, skipped: 0 };
  const marks = ids.map(() => "?").join(",");
  const sql = complete
    ? `UPDATE submission_properties SET row_status = 'complete', completed_at = datetime('now')
        WHERE id IN (${marks}) AND row_status = 'incomplete' AND TRIM(COALESCE(llpg_reference, '')) != ''`
    : `UPDATE submission_properties SET row_status = 'incomplete', completed_at = NULL
        WHERE id IN (${marks}) AND row_status = 'complete'`;
  const changed = Number(getDb().prepare(sql).run(...ids).changes);
  return { changed, skipped: ids.length - changed };
}

/** POC: no call to RBIS yet - complete rows are simply marked as submitted. */
export function submitToRbis(ids: number[], userId: number): { changed: number; skipped: number } {
  if (ids.length === 0) return { changed: 0, skipped: 0 };
  const marks = ids.map(() => "?").join(",");
  const changed = Number(
    getDb()
      .prepare(
        `UPDATE submission_properties
            SET row_status = 'submitted', rbis_submitted_at = datetime('now'), rbis_submitted_by = ?
          WHERE id IN (${marks}) AND row_status = 'complete'`,
      )
      .run(userId, ...ids).changes,
  );
  return { changed, skipped: ids.length - changed };
}

// ---------------------------------------------------------------------------
// LLPG lookup
// ---------------------------------------------------------------------------

const CONCURRENCY = 4;

/** Flag rows that have no LLPG as pending. Returns the ids to look up. */
export function queueLookups(where: { submissionId?: number; ids?: number[] }): number[] {
  const db = getDb();
  const cond: string[] = ["TRIM(COALESCE(llpg_reference, '')) = ''", "row_status != 'submitted'"];
  const params: number[] = [];
  if (where.submissionId !== undefined) {
    cond.push("submission_id = ?");
    params.push(where.submissionId);
  }
  if (where.ids) {
    if (where.ids.length === 0) return [];
    cond.push(`id IN (${where.ids.map(() => "?").join(",")})`);
    params.push(...where.ids);
  }
  const ids = (
    db
      .prepare(`SELECT id FROM submission_properties WHERE ${cond.join(" AND ")}`)
      .all(...params) as { id: number }[]
  ).map((r) => r.id);
  if (ids.length > 0) {
    db.prepare(
      `UPDATE submission_properties SET lookup_status = 'pending', lookup_note = NULL
        WHERE id IN (${ids.map(() => "?").join(",")})`,
    ).run(...ids);
  }
  return ids;
}

async function lookupOne(id: number) {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT p.sub_building, p.building_number, s.building_name, s.street_reference, s.postcode
         FROM submission_properties p JOIN submissions s ON s.id = p.submission_id WHERE p.id = ?`,
    )
    .get(id) as Record<string, string | null> | undefined;
  if (!row) return;

  const result = await lookupLlpg({
    subBuilding: row.sub_building ?? "",
    buildingNumber: row.building_number ?? "",
    buildingName: row.building_name ?? "",
    streetReference: row.street_reference ?? "",
    postcode: row.postcode ?? "",
  });

  // Only write if nobody has typed an LLPG in the meantime.
  if (result.status === "found") {
    db.prepare(
      `UPDATE submission_properties
          SET llpg_reference = ?, usrn = ?, matched_address = ?, lookup_status = 'found',
              lookup_note = ?
        WHERE id = ? AND TRIM(COALESCE(llpg_reference, '')) = ''`,
    ).run(result.uprn, result.usrn, result.address, result.how, id);
  } else {
    db.prepare(
      `UPDATE submission_properties SET lookup_status = ?, lookup_note = ?
        WHERE id = ? AND TRIM(COALESCE(llpg_reference, '')) = ''`,
    ).run(result.status, result.note, id);
  }
}

/** Look up each id (already queued) with limited concurrency. Never throws. */
export async function runLookups(ids: number[]) {
  const queue = [...ids];
  const worker = async () => {
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
      try {
        await lookupOne(id);
      } catch {
        getDb()
          .prepare(
            `UPDATE submission_properties SET lookup_status = 'error', lookup_note = 'Lookup failed unexpectedly'
              WHERE id = ? AND lookup_status = 'pending'`,
          )
          .run(id);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, ids.length) }, worker));
}
