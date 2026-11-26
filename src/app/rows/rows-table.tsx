"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { BANDS } from "@/lib/inspection";
import type { WorkRow } from "@/lib/rows";
import {
  lookupRows,
  saveRow,
  setRowsComplete,
  submitRowsToRbis,
  type RowActionResult,
} from "../actions";

type Draft = Pick<
  WorkRow,
  | "buildingNumber"
  | "subBuilding"
  | "llpgReference"
  | "liabilityPartyPin"
  | "liablePartyNames"
  | "propertyOccupied"
  | "voidCharge"
  | "provisionalBand"
>;

const toDraft = (r: WorkRow): Draft => ({
  buildingNumber: r.buildingNumber,
  subBuilding: r.subBuilding,
  llpgReference: r.llpgReference,
  liabilityPartyPin: r.liabilityPartyPin,
  liablePartyNames: r.liablePartyNames,
  propertyOccupied: r.propertyOccupied,
  voidCharge: r.voidCharge,
  provisionalBand: r.provisionalBand,
});

const STATUS_LABEL = {
  incomplete: ["Incomplete", "status-received"],
  complete: ["Complete", "status-processed"],
  submitted: ["Submitted to RBIS", "status-submitted"],
} as const;

export function RowsTable({ rows }: { rows: WorkRow[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [notice, setNotice] = useState<RowActionResult | null>(null);
  const [busy, start] = useTransition();

  // Rows still being looked up: refresh until they settle.
  const hasPending = rows.some((r) => r.lookupStatus === "pending");
  useEffect(() => {
    if (!hasPending) return;
    const t = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(t);
  }, [hasPending, router]);

  const chosen = rows.filter((r) => selected.has(r.id));
  const chosenComplete = chosen.filter((r) => r.rowStatus === "complete");
  const chosenReady = chosen.filter((r) => r.rowStatus === "incomplete" && r.llpgReference);
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));

  const run = (fn: () => Promise<RowActionResult>, clear = false) =>
    start(async () => {
      setNotice(await fn());
      if (clear) setSelected(new Set());
    });

  function toggle(id: number) {
    setSelected((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  }

  function startEdit(r: WorkRow) {
    setEditingId(r.id);
    setDraft(toDraft(r));
    setNotice(null);
  }

  function save(id: number) {
    if (!draft) return;
    start(async () => {
      const res = await saveRow(id, draft);
      setNotice(res);
      if (res.ok) {
        setEditingId(null);
        setDraft(null);
      }
    });
  }

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) =>
    setDraft((d) => (d ? { ...d, [k]: v } : d));

  if (rows.length === 0) return <p className="empty">No rows found.</p>;

  return (
    <>
      <div className="bulk-bar" role="region" aria-label="Actions for selected rows">
        <span>
          <strong>{chosen.length}</strong> selected
        </span>
        <button
          type="button"
          className="button button-secondary button-small"
          disabled={busy || chosenReady.length === 0}
          onClick={() =>
            run(
              () =>
                setRowsComplete(
                  chosenReady.map((r) => r.id),
                  true,
                ),
              true,
            )
          }
        >
          Mark complete ({chosenReady.length})
        </button>
        <button
          type="button"
          className="button button-secondary button-small"
          disabled={busy || chosenComplete.length === 0}
          onClick={() =>
            run(
              () =>
                setRowsComplete(
                  chosenComplete.map((r) => r.id),
                  false,
                ),
              true,
            )
          }
        >
          Reopen ({chosenComplete.length})
        </button>
        <button
          type="button"
          className="button button-small"
          disabled={busy || chosenComplete.length === 0}
          onClick={() => {
            const n = chosenComplete.length;
            if (
              window.confirm(
                `Submit ${n} complete row${n === 1 ? "" : "s"} to RBIS?\n\n(Proof of concept: rows are only marked as submitted.)`,
              )
            ) {
              run(
                () =>
                  submitRowsToRbis(
                    chosenComplete.map((r) => r.id),
                  ),
                true,
              );
            }
          }}
        >
          Submit to RBIS ({chosenComplete.length})
        </button>
        {notice && (
          <span className={notice.ok ? "bulk-msg" : "bulk-msg bulk-msg-error"} role="status">
            {notice.message}
          </span>
        )}
      </div>

      <div className="table-scroll">
        <table className="data-table rows-table">
          <thead>
            <tr>
              <th scope="col">
                <input
                  type="checkbox"
                  aria-label="Select all rows shown"
                  checked={allSelected}
                  onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)))}
                />
              </th>
              <th scope="col">Return</th>
              <th scope="col">Sub building</th>
              <th scope="col">Building</th>
              <th scope="col">Number</th>
              <th scope="col">Post code</th>
              <th scope="col">LLPG</th>
              <th scope="col">Liability PIN</th>
              <th scope="col">Liable party</th>
              <th scope="col">Occ.</th>
              <th scope="col">Void</th>
              <th scope="col">Band</th>
              <th scope="col">Status</th>
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const editing = editingId === r.id && draft ? draft : null;
              const missing = !r.llpgReference;
              const [statusText, statusClass] = STATUS_LABEL[r.rowStatus];
              return (
                <tr
                  key={r.id}
                  className={missing && r.rowStatus !== "submitted" ? "row-attention" : undefined}
                >
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Select ${r.reference} line ${r.lineNo}`}
                      checked={selected.has(r.id)}
                      onChange={() => toggle(r.id)}
                    />
                  </td>
                  <td className="nowrap">
                    <Link href={`/submissions/${r.submissionId}`}>{r.reference}</Link>
                    <div className="muted small">line {r.lineNo}</div>
                  </td>
                  {editing ? (
                    <>
                      <td>
                        <input
                          value={editing.subBuilding}
                          onChange={(e) => set("subBuilding", e.target.value)}
                          aria-label="Sub building"
                        />
                      </td>
                      <td>{r.buildingName}</td>
                      <td>
                        <input
                          value={editing.buildingNumber}
                          onChange={(e) => set("buildingNumber", e.target.value)}
                          aria-label="Building number"
                          className="narrow"
                        />
                      </td>
                      <td className="nowrap">{r.postcode}</td>
                      <td>
                        <input
                          value={editing.llpgReference}
                          onChange={(e) => set("llpgReference", e.target.value)}
                          aria-label="LLPG reference"
                          inputMode="numeric"
                          className="mono"
                        />
                      </td>
                      <td>
                        <input
                          value={editing.liabilityPartyPin}
                          onChange={(e) => set("liabilityPartyPin", e.target.value)}
                          aria-label="Liability party PIN"
                          className="mono"
                        />
                      </td>
                      <td>
                        <input
                          value={editing.liablePartyNames}
                          onChange={(e) => set("liablePartyNames", e.target.value)}
                          aria-label="Liable party names"
                        />
                      </td>
                      <td>
                        <select
                          value={editing.propertyOccupied}
                          onChange={(e) => set("propertyOccupied", e.target.value as "Y" | "N")}
                          aria-label="Occupied"
                        >
                          <option value="Y">Yes</option>
                          <option value="N">No</option>
                        </select>
                      </td>
                      <td>
                        <select
                          value={editing.voidCharge}
                          onChange={(e) => set("voidCharge", e.target.value as "Y" | "N")}
                          aria-label="Void charge"
                        >
                          <option value="Y">Yes</option>
                          <option value="N">No</option>
                        </select>
                      </td>
                      <td>
                        <select
                          value={editing.provisionalBand}
                          onChange={(e) => set("provisionalBand", e.target.value as Draft["provisionalBand"])}
                          aria-label="Band"
                        >
                          {BANDS.map((b) => (
                            <option key={b}>{b}</option>
                          ))}
                        </select>
                      </td>
                    </>
                  ) : (
                    <>
                      <td>{r.subBuilding}</td>
                      <td>{r.buildingName}</td>
                      <td>{r.buildingNumber}</td>
                      <td className="nowrap">{r.postcode}</td>
                      <td>
                        <LlpgCell row={r} />
                      </td>
                      <td className="mono">{r.liabilityPartyPin}</td>
                      <td>{r.liablePartyNames}</td>
                      <td>{r.propertyOccupied === "Y" ? "Yes" : "No"}</td>
                      <td>{r.voidCharge === "Y" ? "Yes" : "No"}</td>
                      <td>
                        <span className="band">{r.provisionalBand}</span>
                      </td>
                    </>
                  )}
                  <td>
                    <span className={`status ${statusClass}`}>{statusText}</span>
                  </td>
                  <td className="row-actions">
                    {editing ? (
                      <>
                        <button type="button" className="button button-small" disabled={busy} onClick={() => save(r.id)}>
                          Save
                        </button>{" "}
                        <button
                          type="button"
                          className="button button-secondary button-small"
                          disabled={busy}
                          onClick={() => {
                            setEditingId(null);
                            setDraft(null);
                          }}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="button button-secondary button-small"
                          disabled={busy}
                          onClick={() => startEdit(r)}
                        >
                          Edit
                        </button>
                        {missing && r.rowStatus !== "submitted" && r.lookupStatus !== "pending" && (
                          <>
                            {" "}
                            <button
                              type="button"
                              className="button button-secondary button-small"
                              disabled={busy}
                              onClick={() => run(() => lookupRows([r.id]))}
                            >
                              Look up
                            </button>
                          </>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        Showing {rows.length} row{rows.length === 1 ? "" : "s"}
        {rows.length >= 1000 ? " (limit reached – narrow the search)" : ""}.
      </p>
    </>
  );
}

function LlpgCell({ row: r }: { row: WorkRow }) {
  if (r.llpgReference) {
    return (
      <>
        <span className="mono">{r.llpgReference}</span>
        {r.lookupStatus === "found" && (
          <div className="muted small" title={r.matchedAddress}>
            Auto-matched{r.matchedAddress ? `: ${r.matchedAddress}` : ""}
          </div>
        )}
        {r.lookupStatus === "manual" && <div className="muted small">Entered manually</div>}
      </>
    );
  }
  if (r.lookupStatus === "pending") return <span className="muted">Looking up…</span>;
  return (
    <>
      <strong className="needs-action">No LLPG – action needed</strong>
      {r.lookupNote && <div className="small">{r.lookupNote}</div>}
    </>
  );
}
