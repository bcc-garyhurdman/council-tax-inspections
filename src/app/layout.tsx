import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { UserNav } from "./user-nav";
import "./globals.css";

export const metadata: Metadata = {
  title: "Inspection returns – Council Tax",
  description: "Building inspection returns for the Council Tax team (proof of concept)",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-GB">
      <body>
        <a href="#main" className="skip-link">
          Skip to main content
        </a>
        <header className="site-header">
          <div className="container header-inner">
            <Link href="/" className="brand">
              <span className="brand-mark" aria-hidden="true" />
              <span>
                Inspection returns
                <span className="brand-sub">Revenues · Council Tax</span>
              </span>
            </Link>
            <Suspense fallback={null}>
              <UserNav />
            </Suspense>
          </div>
        </header>
        <div className="poc-banner">
          <div className="container">
            <strong className="tag">Proof of concept</strong> Data is stored locally in SQLite and is
            not sent to RBIS.
          </div>
        </div>
        <main id="main" className="container main">
          {children}
        </main>
      </body>
    </html>
  );
}
