import Link from "next/link";
import { Suspense } from "react";
import { requireUser } from "@/lib/session";
import { listSubmissions } from "@/lib/submissions";

export default function HomePage({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<p className="muted">Loading…</p>}>
      <Home searchParams={searchParams} />
    </Suspense>
  );
}

async function Home({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const user = await requireUser();
  const { denied } = await searchParams;

  const mine = user.role === "inspector" ? { submittedBy: user.id } : {};
  const received = listSubmissions({ ...mine, status: "received" }).length;
  const processed = listSubmissions({ ...mine, status: "processed" }).length;

  return (
    <>
      {denied && (
        <div className="alert alert-error" role="alert">
          You don&apos;t have access to that page.
        </div>
      )}
      <h1>Welcome, {user.name.split(" ")[0]}</h1>

      <div className="stats">
        <div className="stat">
          <span className="stat-value">{received}</span>
          <span className="stat-label">Awaiting Council Tax</span>
        </div>
        <div className="stat">
          <span className="stat-value">{processed}</span>
          <span className="stat-label">Processed</span>
        </div>
      </div>

      <div className="cards">
        {user.role === "inspector" ? (
          <>
            <Link href="/submit" className="card card-primary">
              <h2>Submit an inspection return</h2>
              <p>Record one property, or a block of flats in one go using a number range.</p>
            </Link>
            <Link href="/submissions" className="card">
              <h2>My returns</h2>
              <p>See what you&apos;ve submitted and whether Council Tax has processed it.</p>
            </Link>
          </>
        ) : (
          <>
            <Link href="/rows?filter=incomplete" className="card card-primary">
              <h2>Property rows</h2>
              <p>Check LLPG look-ups, edit rows, mark them complete and submit them to RBIS.</p>
            </Link>
            <Link href="/submissions?status=received" className="card">
              <h2>Returns awaiting processing</h2>
              <p>Review new returns from building inspectors and mark them processed.</p>
            </Link>
            <Link href="/submissions" className="card">
              <h2>All returns</h2>
              <p>Search every return and export to CSV.</p>
            </Link>
          </>
        )}
      </div>
    </>
  );
}
