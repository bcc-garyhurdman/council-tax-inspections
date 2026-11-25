"use client";

import { useState } from "react";
import {
  MAX_PROPERTIES,
  PROPERTY_LABELS,
  expandRanges,
  summariseNumbers,
  type Parity,
  type RangeSegment,
} from "@/lib/inspection";

export type NumberField = "buildingNumber" | "subBuilding";

const emptySegment = (): RangeSegment => ({ from: "", to: "", parity: "all" });

/**
 * Creates one property per number, from one or more ranges (each all / odd / even).
 * Details are then filled in by selecting the new properties and using "Edit selected".
 *
 * Inputs here deliberately have no `name`, so they're never posted with the main form.
 */
export function RangeBuilder({
  spaceLeft,
  onAdd,
}: {
  spaceLeft: number;
  /** Returns how many were added and how many skipped as already in the list. */
  onAdd: (field: NumberField, values: string[]) => { added: number; skipped: number };
}) {
  const [field, setField] = useState<NumberField>("buildingNumber");
  const [prefix, setPrefix] = useState("");
  const [suffix, setSuffix] = useState("");
  const [segments, setSegments] = useState<RangeSegment[]>([emptySegment()]);
  const [result, setResult] = useState<string | null>(null);

  const { numbers, errors, tooMany } = expandRanges(segments);
  const values = numbers.map((n) => `${prefix}${n}${suffix}`);
  const hasErrors = Object.keys(errors).length > 0;
  const overLimit = tooMany || values.length > spaceLeft;
  const canAdd = values.length > 0 && !hasErrors && !overLimit;

  function updateSegment(i: number, patch: Partial<RangeSegment>) {
    setSegments((s) => s.map((seg, j) => (j === i ? { ...seg, ...patch } : seg)));
    setResult(null);
  }

  function add() {
    const { added, skipped } = onAdd(field, values);
    setResult(
      `Added ${added} ${added === 1 ? "property" : "properties"}` +
        (skipped ? ` (${skipped} already in the list)` : "") +
        (added ? " and selected them. Use “Edit selected” to fill in their details." : "."),
    );
    setSegments([emptySegment()]);
  }

  return (
    <details className="range-builder" open>
      <summary>Add a range of properties</summary>
      {/* Stop Enter in these inputs from submitting the whole return. */}
      <div className="range-body" onKeyDown={(e) => {
        if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") e.preventDefault();
      }}>
        <div className="range-row">
          <label className="inline-select">
            Number the
            <select value={field} onChange={(e) => setField(e.target.value as NumberField)}>
              <option value="buildingNumber">{PROPERTY_LABELS.buildingNumber}</option>
              <option value="subBuilding">{PROPERTY_LABELS.subBuilding}</option>
            </select>
          </label>
          <label className="inline-select">
            Prefix
            <input size={8} value={prefix} placeholder={field === "subBuilding" ? "Flat " : ""}
              onChange={(e) => setPrefix(e.target.value)} />
          </label>
          <label className="inline-select">
            Suffix
            <input size={4} value={suffix} placeholder="e.g. A" onChange={(e) => setSuffix(e.target.value)} />
          </label>
        </div>

        <table className="segments">
          <thead>
            <tr>
              <th scope="col">From</th>
              <th scope="col">To</th>
              <th scope="col">Numbers</th>
              <th scope="col"><span className="visually-hidden">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {segments.map((seg, i) => (
              <tr key={i}>
                <td>
                  <input size={5} inputMode="numeric" aria-label={`Range ${i + 1} from`} value={seg.from}
                    aria-invalid={!!errors[i]} onChange={(e) => updateSegment(i, { from: e.target.value })} />
                </td>
                <td>
                  <input size={5} inputMode="numeric" aria-label={`Range ${i + 1} to`} value={seg.to}
                    placeholder="(single)" aria-invalid={!!errors[i]}
                    onChange={(e) => updateSegment(i, { to: e.target.value })} />
                </td>
                <td>
                  <select aria-label={`Range ${i + 1} numbers`} value={seg.parity}
                    onChange={(e) => updateSegment(i, { parity: e.target.value as Parity })}>
                    <option value="all">All</option>
                    <option value="odd">Odd only</option>
                    <option value="even">Even only</option>
                  </select>
                </td>
                <td>
                  <button type="button" className="icon-button" aria-label={`Remove range ${i + 1}`}
                    title="Remove this range" disabled={segments.length === 1}
                    onClick={() => setSegments((s) => s.filter((_, j) => j !== i))}>✕</button>
                  {errors[i] && <span className="error-message inline">{errors[i]}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <button type="button" className="link-button" onClick={() => setSegments((s) => [...s, emptySegment()])}>
          + Add another range
        </button>

        <p className={`range-preview${overLimit ? " error-message" : ""}`} aria-live="polite">
          {overLimit
            ? `That's more than the ${spaceLeft} properties left on this return (limit ${MAX_PROPERTIES}).`
            : values.length > 0
              ? <><strong>{values.length} {values.length === 1 ? "property" : "properties"}:</strong> {summariseNumbers(values)}</>
              : "Enter a From number (and a To number for a range). Example: even 2 to 20, then even 40 to 50."}
        </p>

        <div className="range-actions">
          <button type="button" className="button" disabled={!canAdd} onClick={add}>
            {canAdd
              ? `Add ${values.length} ${values.length === 1 ? "property" : "properties"} to the list`
              : "Add to the list"}
          </button>
          {result && <p className="range-result" role="status">{result}</p>}
        </div>
      </div>
    </details>
  );
}
