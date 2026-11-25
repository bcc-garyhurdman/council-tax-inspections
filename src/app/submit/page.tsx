import { Suspense } from "react";
import { requireUser } from "@/lib/session";
import { SubmissionForm } from "./submission-form";

export const metadata = { title: "New inspection return – Council Tax" };

export default function SubmitPage() {
  return (
    <>
      <h1>New inspection return</h1>
      <p className="lede">
        Details in <strong>Property details</strong> apply to every property in this return. For
        several properties, use <strong>Add a range</strong> to create them (for example even
        2–20 and 40–50). They&apos;re selected automatically, so choose <strong>Edit selected</strong>{" "}
        to fill in their details in one go.
      </p>
      <Suspense fallback={<p className="muted">Loading form…</p>}>
        <Form />
      </Suspense>
    </>
  );
}

async function Form() {
  const user = await requireUser(["inspector"]);
  return <SubmissionForm defaultInspectorName={user.name} />;
}
