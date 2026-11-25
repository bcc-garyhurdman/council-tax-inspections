"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BANDS, PROPERTY_LABELS, summariseNumbers, type PropertyRow } from "@/lib/inspection";

type Field = keyof PropertyRow;

type FieldDef = {
  key: Field;
  options?: { value: string; label: string }[];
  /** Shown when several properties are being edited and the value is normally unique. */
  uniqueHint?: boolean;
  wide?: boolean;
  numeric?: boolean;
  /** Shown after the label, e.g. "if known". */
  optionalNote?: string;
};

const YES_NO = [
  { value: "Y", label: "Yes" },
  { value: "N", label: "No" },
];

const SECTIONS: { title: string; fields: FieldDef[] }[] = [
  {
    title: "Address",
    fields: [
      { key: "buildingNumber", uniqueHint: true },
      { key: "subBuilding", uniqueHint: true },
      { key: "llpgReference", uniqueHint: true, numeric: true, optionalNote: "if known" },
    ],
  },
  {
    title: "Liability",
    fields: [
      { key: "liabilityPartyPin" },
      { key: "liablePartyNames", wide: true },
    ],
  },
  {
    title: "Status and band",
    fields: [
      { key: "propertyOccupied", options: YES_NO },
      { key: "voidCharge", options: YES_NO },
      { key: "provisionalBand", options: BANDS.map((b) => ({ value: b, label: b })) },
    ],
  },
];

const ALL_FIELDS = SECTIONS.flatMap((s) => s.fields.map((f) => f.key));

/** The shared value for a field, or null when the selected properties differ. */
function commonValue(rows: PropertyRow[], key: Field): string | null {
  const first = rows[0]?.[key] ?? "";
  return rows.every((r) => r[key] === first) ? first : null;
}

export function describeProperty(r: PropertyRow) {
  return [r.subBuilding, r.buildingNumber].filter(Boolean).join(", ") || "(no number yet)";
}

/**
 * Edit one or many properties at once. Only fields the user changes are applied;
 * everything else keeps each property's own value.
 */
export function EditPropertiesDialog({
  rows,
  onApply,
  onClose,
}: {
  rows: PropertyRow[];
  onApply: (patch: Partial<PropertyRow>) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const many = rows.length > 1;

  const [common] = useState(() =>
    Object.fromEntries(ALL_FIELDS.map((k) => [k, commonValue(rows, k)])) as Record<Field, string | null>,
  );
  const [values, setValues] = useState<Record<Field, string>>(() =>
    Object.fromEntries(ALL_FIELDS.map((k) => [k, common[k] ?? ""])) as Record<Field, string>,
  );
  const [changed, setChanged] = useState<Set<Field>>(new Set());

  useEffect(() => {
    // No cleanup needed: unmounting removes the dialog from the page, which closes it.
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  function change(key: Field, value: string) {
    setValues((v) => ({ ...v, [key]: value }));
    setChanged((c) => {
      const next = new Set(c);
      // Changing a field back to its original shared value means "no change".
      if (common[key] !== null && value === common[key]) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function undo(key: Field) {
    setValues((v) => ({ ...v, [key]: common[key] ?? "" }));
    setChanged((c) => {
      const next = new Set(c);
      next.delete(key);
      return next;
    });
  }

  function apply(e: React.FormEvent) {
    // This form is portalled out of the main form in the DOM, but React events still bubble
    // through the component tree, so stop it reaching the main form's submit handler.
    e.preventDefault();
    e.stopPropagation();
    const patch: Partial<PropertyRow> = {};
    for (const key of changed) {
      (patch as Record<Field, string>)[key] = values[key].trim();
    }
    onApply(patch);
    dialogRef.current?.close();
  }

  const title = many ? `Edit ${rows.length} properties` : `Edit property: ${describeProperty(rows[0])}`;

  return createPortal(
    <dialog ref={dialogRef} className="modal" aria-labelledby="edit-dialog-title" onClose={onClose}>
      <form onSubmit={apply} method="dialog">
        <header className="modal-header">
          <h2 id="edit-dialog-title">{title}</h2>
          <button type="button" className="icon-button" aria-label="Close" onClick={() => dialogRef.current?.close()}>
            ✕
          </button>
        </header>

        <div className="modal-body">
          {many && (
            <p className="hint">
              <strong>Properties:</strong> {summariseNumbers(rows.map(describeProperty))}
              <br />
              Only the fields you change are updated. Fields marked <span className="mixed-tag">Mixed</span>{" "}
              have different values at the moment and are left alone unless you change them.
            </p>
          )}

          {SECTIONS.map((section) => (
            <fieldset key={section.title} className="modal-section">
              <legend>{section.title}</legend>
              <div className="modal-grid">
                {section.fields.map((f) => {
                  const mixed = common[f.key] === null;
                  const isChanged = changed.has(f.key);
                  const id = `edit-${f.key}`;
                  return (
                    <div key={f.key} className={`modal-field${f.wide ? " wide" : ""}${isChanged ? " changed" : ""}`}>
                      <label htmlFor={id}>
                        {PROPERTY_LABELS[f.key]}
                        {f.optionalNote && <span className="optional">({f.optionalNote})</span>}
                        {mixed && !isChanged && <span className="mixed-tag">Mixed</span>}
                        {isChanged && (
                          <button type="button" className="link-button undo" onClick={() => undo(f.key)}>
                            Undo
                          </button>
                        )}
                      </label>
                      {f.options ? (
                        <select id={id} value={values[f.key]} onChange={(e) => change(f.key, e.target.value)}>
                          {mixed && !isChanged && <option value="">Keep each property&apos;s value</option>}
                          {f.options.map((o) => (
                            <option key={o.value} value={o.value}>{o.label}</option>
                          ))}
                        </select>
                      ) : (
                        <input id={id} value={values[f.key]} inputMode={f.numeric ? "numeric" : undefined}
                          placeholder={mixed && !isChanged ? "Mixed – leave blank to keep" : ""}
                          onChange={(e) => change(f.key, e.target.value)} />
                      )}
                      {many && f.uniqueHint && isChanged && (
                        <p className="hint warn">This will give all {rows.length} properties the same value.</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </fieldset>
          ))}
        </div>

        <footer className="modal-footer">
          <button type="button" className="button button-secondary" onClick={() => dialogRef.current?.close()}>
            Cancel
          </button>
          <button type="submit" className="button" disabled={changed.size === 0}>
            {changed.size === 0
              ? "No changes yet"
              : `Apply ${changed.size} ${changed.size === 1 ? "change" : "changes"}` +
                (many ? ` to ${rows.length} properties` : "")}
          </button>
        </footer>
      </form>
    </dialog>,
    document.body,
  );
}
