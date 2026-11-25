// Shared, client-safe definitions for an inspection submission.

export type YesNo = "Y" | "N";

export const BANDS = ["A", "B", "C", "D", "E", "F", "G", "H"] as const;
export type Band = (typeof BANDS)[number];

export const MAX_PROPERTIES = 500;

/** Details that apply to every property in one submission. */
export type SharedDetails = {
  streetReference: string;
  buildingName: string;
  postcode: string;
  propertyStartDate: string; // yyyy-mm-dd
  controlAdminUnit: string;
  planningReference: string;
  inspectorName: string;
  barToBeIssued: YesNo;
  barText: string;
  rbisNotes: string;
  rbisPropertyNotes: string;
};

/** Details that can differ for each property (e.g. each flat in a block). */
export type PropertyRow = {
  buildingNumber: string;
  subBuilding: string;
  llpgReference: string;
  liabilityPartyPin: string;
  liablePartyNames: string;
  propertyOccupied: YesNo;
  voidCharge: YesNo;
  provisionalBand: Band;
};

export const SHARED_LABELS: Record<keyof SharedDetails, string> = {
  streetReference: "Street reference",
  buildingName: "Building name",
  postcode: "Post code",
  propertyStartDate: "Property start date",
  controlAdminUnit: "Control admin unit",
  planningReference: "Planning reference number",
  inspectorName: "Inspector's name",
  barToBeIssued: "BAR to be issued",
  barText: "Text to be added on BAR",
  rbisNotes: "Notes to be added to RBIS",
  rbisPropertyNotes: "Notes to be added to RBIS property note screen",
};

export const PROPERTY_LABELS: Record<keyof PropertyRow, string> = {
  buildingNumber: "Building number",
  subBuilding: "Sub building",
  llpgReference: "LLPG reference",
  liabilityPartyPin: "Liability party PIN",
  liablePartyNames: "Liable party name(s)",
  propertyOccupied: "Property occupied",
  voidCharge: "Empty property void charge to be raised",
  provisionalBand: "Provisional band",
};

export function emptyProperty(defaults?: Partial<PropertyRow>): PropertyRow {
  return {
    buildingNumber: "",
    subBuilding: "",
    llpgReference: "",
    liabilityPartyPin: "",
    liablePartyNames: "",
    propertyOccupied: "N",
    voidCharge: "N",
    provisionalBand: "A",
    ...defaults,
  };
}

export type Parity = "all" | "odd" | "even";

/** One part of a range, e.g. 2 to 20 (even). Leave `to` blank for a single number. */
export type RangeSegment = { from: string; to: string; parity: Parity };

export type RangeResult = {
  /** Unique numbers in the order the segments were entered. */
  numbers: number[];
  /** Error per segment index, for segments that couldn't be read. */
  errors: Record<number, string>;
  tooMany: boolean;
};

const WHOLE_NUMBER = /^\d{1,5}$/;

/**
 * Expand several segments into one list of numbers, e.g.
 * [2–20 even, 40–50 even] → 2, 4 … 20, 40, 42 … 50.
 * Overlapping segments are de-duplicated.
 */
export function expandRanges(segments: RangeSegment[]): RangeResult {
  const seen = new Set<number>();
  const numbers: number[] = [];
  const errors: Record<number, string> = {};
  let tooMany = false;

  segments.forEach((seg, i) => {
    const fromText = seg.from.trim();
    const toText = seg.to.trim();
    if (!fromText && !toText) return; // ignore empty segments
    if (!WHOLE_NUMBER.test(fromText) || (toText && !WHOLE_NUMBER.test(toText))) {
      errors[i] = "Use whole numbers";
      return;
    }
    const a = Number(fromText);
    const b = toText ? Number(toText) : a;
    const [start, end] = a <= b ? [a, b] : [b, a];
    let matched = 0;
    for (let n = start; n <= end; n++) {
      if (seg.parity === "odd" && n % 2 === 0) continue;
      if (seg.parity === "even" && n % 2 !== 0) continue;
      matched++;
      if (seen.has(n)) continue;
      if (numbers.length >= MAX_PROPERTIES) {
        tooMany = true;
        return;
      }
      seen.add(n);
      numbers.push(n);
    }
    if (matched === 0) errors[i] = `No ${seg.parity} numbers in this range`;
  });

  return { numbers, errors, tooMany };
}

/** Short human summary, e.g. "2, 4, 6 … 48, 50". */
export function summariseNumbers(values: string[]): string {
  return values.length <= 6
    ? values.join(", ")
    : `${values.slice(0, 3).join(", ")} … ${values.slice(-2).join(", ")}`;
}

export function formatPropertyAddress(
  p: Pick<PropertyRow, "subBuilding" | "buildingNumber">,
  shared: Pick<SharedDetails, "buildingName">,
): string {
  return [p.subBuilding, shared.buildingName, p.buildingNumber].filter(Boolean).join(", ");
}

export type FieldErrors = Record<string, string>;

export type SubmissionFormState = {
  errors?: FieldErrors;
  message?: string;
};
