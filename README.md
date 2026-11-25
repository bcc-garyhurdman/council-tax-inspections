# Inspection returns – Council Tax (proof of concept)

A Next.js app for building inspectors to submit inspection returns to the Council Tax team in
Revenues. For the POC, data is stored in a local SQLite database rather than being sent to RBIS.

## Running it

Requires Node.js 22.13+ (uses the built-in `node:sqlite`, so there are no native modules to compile).

```bash
npm install
npm run dev          # http://localhost:3000
```

The database is created on first request at `data/council-tax.db` (override with `DATABASE_PATH`).

### Demo accounts

| Username     | Role               | Can…                                                     |
| ------------ | ------------------ | -------------------------------------------------------- |
| `inspector`  | Building inspector | Submit returns, view their own returns                   |
| `counciltax` | Council Tax team   | View all returns, mark processed / reopen, export to CSV |

Password for both: `ChangeMe123!` (set `SEED_PASSWORD` before first run to change it). Delete the
`data/` folder to reset everything.

## How a return is structured

A **return** (reference `INS-YYYY-NNNNNN`) has:

- **Shared details** that apply to every property: street reference, building name, post code,
  property start date, control admin unit, planning reference, inspector's name, BAR to be issued
  (Y/N), BAR text, RBIS notes, RBIS property note screen notes.
- **One or more properties**, each with: building number, sub building, LLPG reference, liability
  party PIN, liable party name(s), occupied (Y/N), void charge to be raised (Y/N), provisional band.

For blocks of flats, **Add a range** generates one line per unit (e.g. `Flat 1`–`Flat 24`, or odd
numbers 1–23) using the defaults for occupied / void charge / band. Lines can then be edited,
duplicated or removed individually. Up to 500 properties per return.

The CSV export gives one row per property with the shared details repeated, ready for loading
elsewhere.

## Code map

| Path                              | What                                                        |
| --------------------------------- | ----------------------------------------------------------- |
| `src/lib/db.ts`                   | SQLite connection, schema, demo-user seed                   |
| `src/lib/session.ts`              | Login, DB-backed sessions (httpOnly cookie), `requireUser()` |
| `src/lib/inspection.ts`           | Field labels, types, range generator (shared client/server) |
| `src/lib/submissions.ts`          | Server-side validation and data access                      |
| `src/app/actions.ts`              | Server actions (login, logout, submit, update status)       |
| `src/app/submit/`                 | Inspector form                                              |
| `src/app/submissions/`            | List and detail views                                       |
| `src/app/api/export/route.ts`     | CSV export (Council Tax team only)                          |
| `src/proxy.ts`                    | Redirects signed-out visitors to `/login`                   |

Every page, action and route handler re-checks the session and role server-side; the proxy is only
an optimistic redirect.

## Before going beyond a POC

- Replace the demo username/password login with the council's identity provider (e.g. Entra ID SSO)
  and map AD groups to the two roles.
- Swap SQLite for the real backend / RBIS integration; `src/lib/submissions.ts` is the seam.
- Confirm field rules with the Council Tax team (which fields are mandatory, LLPG/UPRN and PIN
  formats, whether post code or start date can differ per property, band list for Wales).
- Add audit logging, data retention rules and a DPIA, as returns contain liable parties' names.
