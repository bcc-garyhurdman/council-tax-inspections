"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { after } from "next/server";
import { authenticate, createSession, destroySession, requireUser } from "@/lib/session";
import { createSubmission, parseSubmission, setSubmissionStatus } from "@/lib/submissions";
import {
  markComplete,
  queueLookups,
  runLookups,
  submitToRbis,
  updateRow,
  validateRowEdit,
} from "@/lib/rows";
import type { SubmissionFormState } from "@/lib/inspection";

function safeNext(value: FormDataEntryValue | null): string {
  const next = typeof value === "string" ? value : "";
  return next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

export async function login(
  _prev: { error?: string },
  formData: FormData,
): Promise<{ error?: string }> {
  const username = String(formData.get("username") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const user = username && password ? authenticate(username, password) : null;
  if (!user) return { error: "Incorrect username or password" };

  await createSession(user.id);
  redirect(safeNext(formData.get("next")));
}

export async function logout() {
  await destroySession();
  redirect("/login");
}

export async function submitInspection(
  _prev: SubmissionFormState,
  formData: FormData,
): Promise<SubmissionFormState> {
  const user = await requireUser(["inspector"]);

  const parsed = parseSubmission(formData);
  if (!parsed.ok) {
    return { errors: parsed.errors, message: "There is a problem with the submission" };
  }

  const { id } = createSubmission(user.id, parsed.shared, parsed.properties);
  // Look up an LLPG for any property the inspector left blank, after the response is sent.
  const pending = queueLookups({ submissionId: id });
  if (pending.length > 0) after(() => runLookups(pending));
  redirect(`/submissions/${id}?created=1`);
}

export async function updateSubmissionStatus(formData: FormData) {
  const user = await requireUser(["council_tax"]);
  const id = Number(formData.get("id"));
  const status = formData.get("status") === "processed" ? "processed" : "received";
  if (Number.isInteger(id) && id > 0) {
    setSubmissionStatus(id, status, user.id);
  }
  refresh();
}

// ---------------------------------------------------------------------------
// Council Tax worker: row-level actions
// ---------------------------------------------------------------------------

export type RowActionResult = { ok: boolean; message: string };

function parseIds(ids: unknown): number[] {
  if (!Array.isArray(ids)) return [];
  return [...new Set(ids.filter((n): n is number => Number.isInteger(n) && n > 0))].slice(0, 1000);
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export async function saveRow(id: number, raw: Record<string, unknown>): Promise<RowActionResult> {
  await requireUser(["council_tax"]);
  const parsed = validateRowEdit(raw);
  if (!parsed.ok) return { ok: false, message: parsed.error };
  if (!Number.isInteger(id) || !updateRow(id, parsed.edit)) return { ok: false, message: "Row not found" };
  refresh();
  return { ok: true, message: "Saved" };
}

export async function setRowsComplete(ids: unknown, complete: boolean): Promise<RowActionResult> {
  await requireUser(["council_tax"]);
  const { changed, skipped } = markComplete(parseIds(ids), complete);
  refresh();
  const skippedNote =
    skipped > 0
      ? complete
        ? ` ${plural(skipped, "row")} skipped (no LLPG, or not incomplete).`
        : ` ${plural(skipped, "row")} skipped (not complete).`
      : "";
  return {
    ok: changed > 0,
    message: `${plural(changed, "row")} ${complete ? "marked complete" : "reopened"}.${skippedNote}`,
  };
}

export async function submitRowsToRbis(ids: unknown): Promise<RowActionResult> {
  const user = await requireUser(["council_tax"]);
  // POC: rows are only marked as submitted; nothing is sent to RBIS.
  const { changed, skipped } = submitToRbis(parseIds(ids), user.id);
  refresh();
  return {
    ok: changed > 0,
    message: `${plural(changed, "row")} submitted to RBIS.${skipped > 0 ? ` ${plural(skipped, "row")} skipped (only complete rows can be submitted).` : ""}`,
  };
}

/** Re-run the OS Places lookup for the given rows, or for every row still missing an LLPG. */
export async function lookupRows(ids?: unknown): Promise<RowActionResult> {
  await requireUser(["council_tax"]);
  const queued = queueLookups(ids === undefined ? {} : { ids: parseIds(ids) });
  if (queued.length > 0) after(() => runLookups(queued));
  refresh();
  return {
    ok: queued.length > 0,
    message: queued.length > 0 ? `Looking up ${plural(queued.length, "row")}…` : "No rows need a lookup.",
  };
}
