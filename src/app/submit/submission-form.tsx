"use client";

import { useActionState, useEffect, useRef, useState, startTransition } from "react";
import { submitInspection } from "../actions";
import {
  BANDS,
  MAX_PROPERTIES,
  PROPERTY_LABELS,
  SHARED_LABELS,
  emptyProperty,
  type Band,
  type PropertyRow,
  type SubmissionFormState,
  type YesNo,
} from "@/lib/inspection";
import { RangeBuilder, type NumberField } from "./range-builder";
import { EditPropertiesDialog } from "./edit-properties-dialog";

type Row = PropertyRow & { key: number };

let nextKey = 1;
const newRow = (values?: Partial<PropertyRow>): Row => ({ ...emptyProperty(values), key: nextKey++ });
const isBlank = (r: Row) =>
  !r.buildingNumber && !r.subBuilding && !r.llpgReference && !r.liabilityPartyPin && !r.liablePartyNames;
/** The house/flat number used for odd/even selection, e.g. 12 from "12A" or "Flat 12". */
const propertyNumber = (r: PropertyRow) =>
  Number((r.buildingNumber.match(/\d+/) ?? r.subBuilding.match(/\d+/) ?? [NaN])[0]);
/** Identifies a property within this return, for spotting duplicates. */
const addressKey = (r: Pick<PropertyRow, "buildingNumber" | "subBuilding">) =>
  `${r.buildingNumber.trim().toUpperCase()}|${r.subBuilding.trim().toUpperCase()}`;

export function SubmissionForm({ defaultInspectorName }: { defaultInspectorName: string }) {
  const [state, formAction, pending] = useActionState<SubmissionFormState, FormData>(
    submitInspection,
    {},
  );
  const errors = state.errors ?? {};
  const errorSummaryRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.errors) errorSummaryRef.current?.focus();
  }, [state]);

  const [rows, setRows] = useState<Row[]>(() => [newRow()]);
  const [barToBeIssued, setBarToBeIssued] = useState<YesNo | "">("");

  // Replace a single untouched starter row rather than leaving a blank line behind.
  const baseRows = rows.length === 1 && isBlank(rows[0]) ? [] : rows;

  function updateRow(key: number, patch: Partial<PropertyRow>) {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  // --- Selection --------------------------------------------------------
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const lastClicked = useRef<number | null>(null);
  /** Keys of the rows being edited in the dialog, or null when it's closed. */
  const [editing, setEditing] = useState<number[] | null>(null);

  const selectedRows = rows.filter((r) => selected.has(r.key));
  const allSelected = rows.length > 0 && selectedRows.length === rows.length;
  const selectAllRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = selectedRows.length > 0 && !allSelected;
    }
  }, [selectedRows.length, allSelected]);

  function toggleRow(index: number, shiftKey: boolean) {
    const key = rows[index].key;
    const turnOn = !selected.has(key);
    const next = new Set(selected);
    // Shift-click selects (or clears) every row between the last click and this one.
    const from = shiftKey && lastClicked.current !== null ? Math.min(lastClicked.current, index) : index;
    const to = shiftKey && lastClicked.current !== null ? Math.max(lastClicked.current, index) : index;
    for (let i = from; i <= to && i < rows.length; i++) {
      if (turnOn) next.add(rows[i].key);
      else next.delete(rows[i].key);
    }
    lastClicked.current = index;
    setSelected(next);
  }

  function selectWhere(predicate: (r: Row) => boolean) {
    setSelected(new Set(rows.filter(predicate).map((r) => r.key)));
    lastClicked.current = null;
  }

  function removeRows(keys: Set<number>) {
    const remaining = rows.filter((r) => !keys.has(r.key));
    setRows(remaining.length ? remaining : [newRow()]);
    setSelected((s) => new Set([...s].filter((k) => !keys.has(k))));
    lastClicked.current = null;
  }

  function applyToRows(keys: number[], patch: Partial<PropertyRow>) {
    const set = new Set(keys);
    setRows((rs) => rs.map((r) => (set.has(r.key) ? { ...r, ...patch } : r)));
  }

  function addRange(field: NumberField, values: string[]) {
    const existing = new Set(baseRows.map(addressKey));
    const fresh = values
      .map((v) => newRow({ [field]: v }))
      .filter((r) => !existing.has(addressKey(r)));
    setRows([...baseRows, ...fresh].slice(0, MAX_PROPERTIES));
    // Select the new properties so their details can be filled in straight away.
    setSelected(new Set(fresh.map((r) => r.key)));
    lastClicked.current = null;
    return { added: fresh.length, skipped: values.length - fresh.length };
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    // Submit manually so React doesn't reset the form if validation fails on the server.
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    startTransition(() => formAction(formData));
  }

  const errorEntries = Object.entries(errors);

  return (
    <form onSubmit={handleSubmit}>
      {errorEntries.length > 0 && (
        <div className="alert alert-error" role="alert" tabIndex={-1} ref={errorSummaryRef}>
          <h2>{state.message ?? "There is a problem"}</h2>
          <ul>
            {errorEntries.map(([field, msg]) => (
              <li key={field}>
                {field.startsWith("properties.")
                  ? `Property ${Number(field.split(".")[1]) + 1}: ${msg}`
                  : msg}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* ---------------------------------------------------------------- */}
      <fieldset className="panel">
        <legend>Property details</legend>
        <div className="grid">
          <TextField name="streetReference" label={SHARED_LABELS.streetReference} error={errors.streetReference} />
          <TextField name="buildingName" label={SHARED_LABELS.buildingName} error={errors.buildingName}
            hint="For example, Riverside Court" />
          <TextField name="postcode" label={SHARED_LABELS.postcode} error={errors.postcode} required
            autoComplete="postal-code" className="input-short" />
          <TextField name="propertyStartDate" label={SHARED_LABELS.propertyStartDate} type="date"
            error={errors.propertyStartDate} required />
          <TextField name="controlAdminUnit" label={SHARED_LABELS.controlAdminUnit} error={errors.controlAdminUnit} />
          <TextField name="planningReference" label={SHARED_LABELS.planningReference}
            error={errors.planningReference} hint="For example, 24/01234/FUL" />
        </div>
      </fieldset>

      {/* ---------------------------------------------------------------- */}
      <fieldset className="panel">
        <legend>
          Properties <span className="count">{rows.length}</span>
        </legend>
        {errors.properties && <p className="error-message">{errors.properties}</p>}

        <RangeBuilder spaceLeft={MAX_PROPERTIES - baseRows.length} onAdd={addRange} />

        <div className="list-toolbar" role="toolbar" aria-label="Property list actions">
          <div className="select-helpers">
            <span className="toolbar-title">Select:</span>
            <button type="button" className="link-button" onClick={() => selectWhere(() => true)}>All</button>
            <button type="button" className="link-button" onClick={() => selectWhere(() => false)}>None</button>
            <button type="button" className="link-button" onClick={() => selectWhere((r) => propertyNumber(r) % 2 === 1)}>Odd numbers</button>
            <button type="button" className="link-button" onClick={() => selectWhere((r) => { const n = propertyNumber(r); return !Number.isNaN(n) && n % 2 === 0; })}>Even numbers</button>
          </div>
          <div className="bulk-actions">
            <span className="selected-count" aria-live="polite">
              {selectedRows.length} of {rows.length} selected
            </span>
            <button type="button" className="button button-small" disabled={selectedRows.length === 0}
              onClick={() => setEditing(selectedRows.map((r) => r.key))}>
              ✎ Edit selected
            </button>
            <button type="button" className="button button-secondary button-small"
              disabled={selectedRows.length === 0}
              onClick={() => {
                if (selectedRows.length === 1 || confirm(`Remove ${selectedRows.length} selected properties?`)) {
                  removeRows(new Set(selected));
                }
              }}>
              Remove selected
            </button>
          </div>
        </div>
        <p className="hint list-tip">Tip: tick one box, then hold Shift and tick another to select everything in between.</p>

        <div className="table-scroll">
          <table className="property-table">
            <thead>
              <tr>
                <th scope="col" className="check-col">
                  <input type="checkbox" ref={selectAllRef} aria-label="Select all properties"
                    checked={allSelected} onChange={() => selectWhere(() => !allSelected)} />
                </th>
                <th scope="col">#</th>
                <th scope="col">{PROPERTY_LABELS.buildingNumber}</th>
                <th scope="col">{PROPERTY_LABELS.subBuilding}</th>
                <th scope="col">{PROPERTY_LABELS.llpgReference} <span className="optional">(if known)</span></th>
                <th scope="col">{PROPERTY_LABELS.liabilityPartyPin}</th>
                <th scope="col">{PROPERTY_LABELS.liablePartyNames}</th>
                <th scope="col">Occupied</th>
                <th scope="col">Void charge</th>
                <th scope="col">Band</th>
                <th scope="col"><span className="visually-hidden">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => {
                const label = (f: keyof PropertyRow) => `${PROPERTY_LABELS[f]}, property ${i + 1}`;
                const err = (f: keyof PropertyRow) => errors[`properties.${i}.${f}`];
                const hasError = Object.keys(errors).some((k) => k.startsWith(`properties.${i}.`));
                const isSelected = selected.has(row.key);
                return (
                  <tr key={row.key} className={[hasError && "row-error", isSelected && "row-selected"].filter(Boolean).join(" ") || undefined}>
                    <td className="check-col">
                      <input type="checkbox" aria-label={`Select property ${i + 1}`} checked={isSelected}
                        onChange={() => { /* handled in onClick so Shift can be read */ }}
                        onClick={(e) => toggleRow(i, e.shiftKey)} />
                    </td>
                    <td className="line-no">{i + 1}</td>
                    <td><CellInput aria-label={label("buildingNumber")} value={row.buildingNumber} error={err("buildingNumber")}
                      onChange={(v) => updateRow(row.key, { buildingNumber: v })} size={6} /></td>
                    <td><CellInput aria-label={label("subBuilding")} value={row.subBuilding} error={err("subBuilding")}
                      onChange={(v) => updateRow(row.key, { subBuilding: v })} size={10} /></td>
                    <td><CellInput aria-label={label("llpgReference")} value={row.llpgReference} error={err("llpgReference")}
                      onChange={(v) => updateRow(row.key, { llpgReference: v })} inputMode="numeric" size={12} /></td>
                    <td><CellInput aria-label={label("liabilityPartyPin")} value={row.liabilityPartyPin} error={err("liabilityPartyPin")}
                      onChange={(v) => updateRow(row.key, { liabilityPartyPin: v })} size={9} /></td>
                    <td><CellInput aria-label={label("liablePartyNames")} value={row.liablePartyNames} error={err("liablePartyNames")}
                      onChange={(v) => updateRow(row.key, { liablePartyNames: v })} size={18} /></td>
                    <td>
                      <select aria-label={label("propertyOccupied")} value={row.propertyOccupied}
                        onChange={(e) => updateRow(row.key, { propertyOccupied: e.target.value as YesNo })}>
                        <option value="Y">Yes</option><option value="N">No</option>
                      </select>
                    </td>
                    <td>
                      <select aria-label={label("voidCharge")} value={row.voidCharge}
                        onChange={(e) => updateRow(row.key, { voidCharge: e.target.value as YesNo })}>
                        <option value="Y">Yes</option><option value="N">No</option>
                      </select>
                    </td>
                    <td>
                      <select aria-label={label("provisionalBand")} value={row.provisionalBand}
                        onChange={(e) => updateRow(row.key, { provisionalBand: e.target.value as Band })}>
                        {BANDS.map((b) => <option key={b}>{b}</option>)}
                      </select>
                    </td>
                    <td className="row-actions">
                      <button type="button" className="icon-button" title="Edit this property"
                        aria-label={`Edit property ${i + 1}`} onClick={() => setEditing([row.key])}>✎</button>
                      <button type="button" className="icon-button" title="Duplicate this property"
                        aria-label={`Duplicate property ${i + 1}`}
                        disabled={rows.length >= MAX_PROPERTIES}
                        onClick={() => setRows((rs) => {
                          const copy = rs.slice();
                          copy.splice(i + 1, 0, { ...row, key: nextKey++ });
                          return copy;
                        })}>⧉</button>
                      <button type="button" className="icon-button" title="Remove this property"
                        aria-label={`Remove property ${i + 1}`}
                        disabled={rows.length === 1 && isBlank(row)}
                        onClick={() => removeRows(new Set([row.key]))}>✕</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="table-footer">
          <button type="button" className="button button-secondary" disabled={rows.length >= MAX_PROPERTIES}
            onClick={() => setRows((rs) => [...rs, newRow()])}>
            + Add a property
          </button>
          {rows.length > 1 && (
            <button type="button" className="link-button danger"
              onClick={() => { if (confirm(`Remove all ${rows.length} properties?`)) removeRows(new Set(rows.map((r) => r.key))); }}>
              Clear all
            </button>
          )}
        </div>
        {editing && (
          <EditPropertiesDialog
            rows={rows.filter((r) => editing.includes(r.key))}
            onApply={(patch) => applyToRows(editing, patch)}
            onClose={() => setEditing(null)}
          />
        )}
        <input type="hidden" name="properties" value={JSON.stringify(rows, (k, v) => (k === "key" ? undefined : v))} />
      </fieldset>

      {/* ---------------------------------------------------------------- */}
      <fieldset className="panel">
        <legend>Billing Authority Report and RBIS notes</legend>
        <div className="field">
          <span className="label" id="bar-label">{SHARED_LABELS.barToBeIssued}<span className="req" aria-hidden="true"> *</span></span>
          {errors.barToBeIssued && <p className="error-message">{errors.barToBeIssued}</p>}
          <div className="radios" role="radiogroup" aria-labelledby="bar-label">
            {(["Y", "N"] as const).map((v) => (
              <label key={v} className="radio">
                <input type="radio" name="barToBeIssued" value={v} required
                  checked={barToBeIssued === v} onChange={() => setBarToBeIssued(v)} />
                {v === "Y" ? "Yes" : "No"}
              </label>
            ))}
          </div>
        </div>
        {barToBeIssued === "Y" && (
          <TextArea name="barText" label={SHARED_LABELS.barText} error={errors.barText} required />
        )}
        <TextArea name="rbisNotes" label={SHARED_LABELS.rbisNotes} error={errors.rbisNotes} />
        <TextArea name="rbisPropertyNotes" label={SHARED_LABELS.rbisPropertyNotes} error={errors.rbisPropertyNotes} />
      </fieldset>

      {/* ---------------------------------------------------------------- */}
      <fieldset className="panel">
        <legend>Inspector</legend>
        <TextField name="inspectorName" label={SHARED_LABELS.inspectorName} error={errors.inspectorName}
          defaultValue={defaultInspectorName} required autoComplete="name" />
      </fieldset>

      <div className="form-actions">
        <button type="submit" className="button button-large" disabled={pending}>
          {pending
            ? "Submitting…"
            : `Submit return (${rows.length} ${rows.length === 1 ? "property" : "properties"})`}
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------

function TextField({
  name, label, error, hint, className, ...rest
}: {
  name: string; label: string; error?: string; hint?: string; className?: string;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className={`field${error ? " field-error" : ""}`}>
      <label htmlFor={name}>
        {label}
        {rest.required && <span className="req" aria-hidden="true"> *</span>}
      </label>
      {hint && <p className="hint" id={`${name}-hint`}>{hint}</p>}
      {error && <p className="error-message" id={`${name}-error`}>{error}</p>}
      <input id={name} name={name} className={className} aria-invalid={!!error}
        aria-describedby={[hint && `${name}-hint`, error && `${name}-error`].filter(Boolean).join(" ") || undefined}
        {...rest} />
    </div>
  );
}

function TextArea({ name, label, error, required }: { name: string; label: string; error?: string; required?: boolean }) {
  return (
    <div className={`field${error ? " field-error" : ""}`}>
      <label htmlFor={name}>
        {label}
        {required && <span className="req" aria-hidden="true"> *</span>}
      </label>
      {error && <p className="error-message" id={`${name}-error`}>{error}</p>}
      <textarea id={name} name={name} rows={3} maxLength={2000} required={required}
        aria-invalid={!!error} aria-describedby={error ? `${name}-error` : undefined} />
    </div>
  );
}

function CellInput({
  value, onChange, error, ...rest
}: {
  value: string; onChange: (v: string) => void; error?: string;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  return (
    <input value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error}
      title={error} className={error ? "input-error" : undefined} {...rest} />
  );
}
