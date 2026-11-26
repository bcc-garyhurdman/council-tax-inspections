import "server-only";

/**
 * OS Places API client (AddressBase Premium) - finds the LLPG reference (UPRN) for a property
 * when the inspector didn't supply one.
 *
 * Strategy: fetch every address in the post code (`/postcode`, a direct lookup rather than a
 * fuzzy search) and match the property on building number and/or building name, plus sub
 * building for flats. If nothing matches, a fuzzy `/find` search is run only to give the
 * Council Tax worker a hint (its result is never accepted automatically).
 *
 * Config (environment, never committed):
 *   OS_PLACES_API_KEY   required
 *   OS_PLACES_BASE_URL  optional, defaults to https://api.os.uk/search/places/v1
 */

const BASE_URL = (process.env.OS_PLACES_BASE_URL ?? "https://api.os.uk/search/places/v1").replace(
  /\/+$/,
  "",
);

const PAGE_SIZE = 100;
const MAX_PAGES = 10;
const CACHE_MS = 5 * 60 * 1000;

export type LookupInput = {
  subBuilding: string;
  buildingName: string;
  buildingNumber: string;
  streetReference: string;
  postcode: string;
};

export type LookupResult =
  | { status: "found"; uprn: string; usrn: string | null; address: string; how: string }
  | { status: "not_found"; note: string }
  | { status: "error"; note: string };

/** One property in the post code, with DPA (postal) and LPI (gazetteer) details merged. */
export type PlaceRecord = {
  uprn: string;
  usrn: string | null;
  address: string;
  number: string; // building number, e.g. "22"
  numberSuffix: string; // e.g. "A" for 22A
  name: string; // building name
  sub: string; // sub building, e.g. "FLAT 3"
  street: string;
};

type Raw = Record<string, unknown>;

// ---------------------------------------------------------------------------
// Matching (pure - no network)
// ---------------------------------------------------------------------------

const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
const normStreet = (s: string) =>
  norm(s)
    .replace(/RD$/, "ROAD")
    .replace(/ST$/, "STREET")
    .replace(/AVE$/, "AVENUE");
const normName = (s: string) => norm(s).replace(/^THE/, "");
/** "Flat 3", "FLAT3", "Apartment 3", "3" all compare equal. */
const normSub = (s: string) => norm(s).replace(/^(FLAT|APARTMENT|APT|UNIT|ROOM|SUITE|STUDIO)/, "");

export type MatchOutcome =
  | { kind: "found"; record: PlaceRecord; how: string }
  | { kind: "none"; note: string }
  | { kind: "ambiguous"; note: string };

const describe = (r: PlaceRecord) => `${r.address} (UPRN ${r.uprn})`;

export function matchInPostcode(input: LookupInput, records: PlaceRecord[]): MatchOutcome {
  const number = norm(input.buildingNumber);
  const name = normName(input.buildingName);
  const sub = normSub(input.subBuilding);
  const street = input.streetReference.trim();
  const streetKey = /^\d+$/.test(street) ? "" : normStreet(street);

  if (!number && !name) {
    return { kind: "none", note: "No building number or building name to match on" };
  }
  if (records.length === 0) {
    return { kind: "none", note: `No addresses found for post code ${input.postcode}` };
  }

  const numMatch = (r: PlaceRecord) =>
    !!number &&
    !!r.number &&
    (number === norm(r.number) ||
      number === norm(r.number + r.numberSuffix) ||
      // "22A" is sometimes held as number 22 + sub building "A"
      (/^[A-Z]$/i.test(r.sub) && number === norm(r.number + r.sub)));
  const nameMatch = (r: PlaceRecord) => !!name && !!r.name && name === normName(r.name);

  // Match on number or name; if both were given and some records satisfy both, prefer those.
  let hits = records.filter((r) => numMatch(r) || nameMatch(r));
  if (number && name) {
    const both = hits.filter((r) => numMatch(r) && nameMatch(r));
    if (both.length > 0) hits = both;
  }
  // "22" should not also match 22A / 22B when an exact 22 exists.
  if (number && !name) {
    const exact = hits.filter((r) => number === norm(r.number + r.numberSuffix) && !/^[A-Z]$/i.test(r.sub));
    if (exact.length > 0) hits = exact;
  }
  if (hits.length === 0) {
    const what = [input.buildingNumber && `number ${input.buildingNumber}`, input.buildingName && `"${input.buildingName}"`]
      .filter(Boolean)
      .join(" / ");
    return { kind: "none", note: `No ${what} at post code ${input.postcode}` };
  }

  // If the inspector gave a street name, the match must be on that street. This catches a wrong
  // post code, where "22" would otherwise match a different property on another street.
  if (streetKey) {
    const sameStreet = (r: PlaceRecord) => {
      const s = normStreet(r.street);
      return !!s && (s === streetKey || (Math.min(s.length, streetKey.length) >= 4 && (s.includes(streetKey) || streetKey.includes(s))));
    };
    const onStreet = hits.filter(sameStreet);
    if (onStreet.length === 0) {
      const found = [...new Set(hits.map((r) => r.street).filter(Boolean))].join(", ");
      return {
        kind: "none",
        note: `${input.buildingNumber || input.buildingName} at ${input.postcode} is on ${found || "another street"}, not ${street} - check the post code or street`,
      };
    }
    hits = onStreet;
  }

  // Sub building (flats).
  if (sub) {
    const flats = hits.filter((r) => r.sub && normSub(r.sub) === sub);
    if (flats.length === 0) {
      const known = hits.filter((r) => r.sub).map((r) => r.sub);
      return {
        kind: "none",
        note: known.length
          ? `Building found but no "${input.subBuilding}" (has: ${[...new Set(known)].slice(0, 8).join(", ")}${known.length > 8 ? "…" : ""})`
          : `Building found but it has no sub-buildings, so no "${input.subBuilding}"`,
      };
    }
    hits = flats;
  } else {
    // No sub building given: prefer the building itself over its flats.
    const whole = hits.filter((r) => !r.sub);
    if (whole.length > 0) hits = whole;
  }

  const unique = [...new Map(hits.map((r) => [r.uprn, r])).values()];
  if (unique.length === 1) {
    const used = [number && "number", name && "name", sub && "sub building"].filter(Boolean).join(" + ");
    return { kind: "found", record: unique[0], how: `Matched on post code + ${used}` };
  }
  return {
    kind: "ambiguous",
    note: `${unique.length} possible matches - add a sub building or check the details: ${unique
      .slice(0, 3)
      .map(describe)
      .join("; ")}${unique.length > 3 ? "…" : ""}`,
  };
}

/** Merge raw DPA/LPI results into one record per UPRN (DPA fields preferred, LPI adds USRN). */
export function mergeRecords(results: Raw[]): PlaceRecord[] {
  const byUprn = new Map<string, PlaceRecord>();
  const s = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");

  for (const res of results) {
    const dpa = res.DPA as Raw | undefined;
    const lpi = res.LPI as Raw | undefined;
    const d = dpa ?? lpi;
    const uprn = s(d?.UPRN);
    if (!d || !uprn) continue;

    const rec =
      byUprn.get(uprn) ??
      ({ uprn, usrn: null, address: "", number: "", numberSuffix: "", name: "", sub: "", street: "" } as PlaceRecord);

    if (dpa) {
      rec.address = s(dpa.ADDRESS) || rec.address;
      rec.number = s(dpa.BUILDING_NUMBER) || rec.number;
      rec.name = s(dpa.BUILDING_NAME) || rec.name;
      rec.sub = s(dpa.SUB_BUILDING_NAME) || rec.sub;
      rec.street = s(dpa.THOROUGHFARE_NAME) || rec.street;
    }
    if (lpi) {
      rec.usrn = s(lpi.USRN) || rec.usrn;
      rec.address ||= s(lpi.ADDRESS);
      rec.number ||= s(lpi.PAO_START_NUMBER);
      rec.numberSuffix ||= s(lpi.PAO_START_SUFFIX);
      rec.name ||= s(lpi.PAO_TEXT);
      rec.sub ||= s(lpi.SAO_TEXT);
      rec.street ||= s(lpi.STREET_DESCRIPTION);
    }
    byUprn.set(uprn, rec);
  }
  return [...byUprn.values()];
}

// ---------------------------------------------------------------------------
// Network
// ---------------------------------------------------------------------------

class PlacesError extends Error {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function get(path: string, params: Record<string, string>): Promise<Raw> {
  const url = `${BASE_URL}${path}?${new URLSearchParams({ ...params, key: process.env.OS_PLACES_API_KEY! })}`;
  const attempt = () => fetch(url, { signal: AbortSignal.timeout(10_000), cache: "no-store" });
  let res: Response;
  try {
    res = await attempt();
    // One polite retry on rate limiting / transient errors.
    if (res.status === 429 || res.status >= 500) {
      await sleep(1000);
      res = await attempt();
    }
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    throw new PlacesError(timedOut ? "OS Places timed out" : "Could not reach OS Places");
  }
  // Never put the URL in an error: it contains the API key.
  if (res.status === 401 || res.status === 403) throw new PlacesError("OS Places rejected the API key");
  if (!res.ok) throw new PlacesError(`OS Places returned HTTP ${res.status}`);
  return (await res.json()) as Raw;
}

const postcodeCache = new Map<string, { at: number; data: Promise<PlaceRecord[]> }>();

/** All addresses in a post code (cached briefly so a block of flats makes one set of calls). */
function addressesInPostcode(postcode: string): Promise<PlaceRecord[]> {
  const key = norm(postcode);
  const hit = postcodeCache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;

  const data = (async () => {
    const all: Raw[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const body = await get("/postcode", {
        postcode,
        dataset: "DPA,LPI",
        maxresults: String(PAGE_SIZE),
        offset: String(page * PAGE_SIZE),
      });
      const results = (body.results as Raw[] | undefined) ?? [];
      all.push(...results);
      const total = Number((body.header as Raw | undefined)?.totalresults ?? 0);
      if (results.length === 0 || all.length >= total) break;
    }
    return mergeRecords(all);
  })();
  postcodeCache.set(key, { at: Date.now(), data });
  data.catch(() => postcodeCache.delete(key)); // don't cache failures
  return data;
}

/** Fuzzy search used only to suggest a hint when nothing matched in the post code. */
async function closestHint(input: LookupInput): Promise<string> {
  const street = /^\d+$/.test(input.streetReference.trim()) ? "" : input.streetReference;
  const query = [input.subBuilding, input.buildingName, input.buildingNumber, street]
    .map((p) => p.trim())
    .filter(Boolean)
    .join(", ");
  if (!query) return "";
  try {
    const body = await get("/find", { query: `${query}, ${input.postcode}`, dataset: "DPA", maxresults: "1", minmatch: "0.7" });
    const best = ((body.results as Raw[] | undefined) ?? [])[0]?.DPA as Raw | undefined;
    if (!best?.ADDRESS) return "";
    // Only worth mentioning if it's in a different post code (the usual cause of a miss).
    return norm(String(best.POSTCODE ?? "")) !== norm(input.postcode)
      ? ` Closest address elsewhere: ${best.ADDRESS} (UPRN ${best.UPRN}) - check the post code.`
      : "";
  } catch {
    return "";
  }
}

export async function lookupLlpg(input: LookupInput): Promise<LookupResult> {
  if (!process.env.OS_PLACES_API_KEY) {
    return { status: "error", note: "OS Places API key is not configured" };
  }
  if (!input.postcode.trim()) return { status: "not_found", note: "No post code to search on" };
  if (!input.buildingNumber.trim() && !input.buildingName.trim()) {
    return { status: "not_found", note: "No building number or building name to match on" };
  }

  try {
    const records = await addressesInPostcode(input.postcode);
    const outcome = matchInPostcode(input, records);
    if (outcome.kind === "found") {
      const r = outcome.record;
      return { status: "found", uprn: r.uprn, usrn: r.usrn, address: r.address, how: outcome.how };
    }
    const hint = outcome.kind === "none" && records.length > 0 ? await closestHint(input) : "";
    return { status: "not_found", note: outcome.note + hint };
  } catch (err) {
    return { status: "error", note: err instanceof PlacesError ? err.message : "OS Places lookup failed" };
  }
}
