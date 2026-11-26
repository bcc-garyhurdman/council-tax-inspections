"use client";

import { useState, useTransition } from "react";
import { lookupRows } from "../actions";

export function LookupAllButton({ missing }: { missing: number }) {
  const [pending, start] = useTransition();
  const [message, setMessage] = useState("");
  if (missing === 0) return null;
  return (
    <div className="inline-actions">
      {message && <span className="muted" role="status">{message}</span>}
      <button
        type="button"
        className="button button-secondary"
        disabled={pending}
        onClick={() => start(async () => setMessage((await lookupRows()).message))}
      >
        Look up all missing LLPGs
      </button>
    </div>
  );
}
