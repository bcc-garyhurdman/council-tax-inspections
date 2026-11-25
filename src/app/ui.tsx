import type { SubmissionStatus } from "@/lib/submissions";

export function StatusTag({ status }: { status: SubmissionStatus }) {
  return status === "processed" ? (
    <span className="status status-processed">Processed</span>
  ) : (
    <span className="status status-received">Awaiting processing</span>
  );
}

/** SQLite datetime('now') values are UTC without a zone marker. */
function parseSqliteUtc(value: string) {
  return new Date(value.includes("T") ? value : `${value.replace(" ", "T")}Z`);
}

export function formatDateTime(value: string) {
  return parseSqliteUtc(value).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/London",
  });
}

export function formatDate(isoDate: string) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export const yesNo = (v: "Y" | "N") => (v === "Y" ? "Yes" : "No");
