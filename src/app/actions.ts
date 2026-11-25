"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { authenticate, createSession, destroySession, requireUser } from "@/lib/session";
import { createSubmission, parseSubmission, setSubmissionStatus } from "@/lib/submissions";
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
