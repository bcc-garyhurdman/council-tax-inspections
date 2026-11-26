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

## LLPG look-up and the Council Tax work queue

When an inspector submits a return, any property with no LLPG reference (UPRN) is looked up
automatically against the OS Places API in the background. It fetches every address in the
post code (`/postcode`, `dataset=DPA,LPI`) and matches the property on **building number or
building name**, plus **sub building** for flats. If a street name was entered, the match must be
on that street (this catches a wrong post code).

- Exactly one matching address → LLPG (and USRN) is filled in.
- No match, several matches, street mismatch, or an API error → the row stays blank and is
  **highlighted** on **Property rows** with the reason, and the closest address in another post
  code if there is one.

For reliable matches, enter the post code, the street name, and the building number or name (plus
the sub building for flats).

Configure it in `.env.local` (git-ignored; never commit the key):

```
OS_PLACES_API_KEY=your-key
# optional, defaults to https://api.os.uk/search/places/v1
OS_PLACES_BASE_URL=
```

**Property rows** (Council Tax team only) is a row-level queue across all returns:

| Status            | Meaning                                                                 |
| ----------------- | ----------------------------------------------------------------------- |
| Incomplete        | Default. Needs checking, or has no LLPG yet                             |
| Complete          | Worker is happy with it. Requires an LLPG                               |
| Submitted to RBIS | Batch-submitted. POC: only marked as submitted, nothing is sent to RBIS |

Filter tabs show All / Incomplete / Complete / Submitted to RBIS; search and "missing LLPG only"
narrow further. Every row can be edited (Edit → Save). Editing the LLPG by hand marks it as
manual; clearing it on a complete row sends the row back to Incomplete. Tick rows, then
**Mark complete**, **Reopen** or **Submit to RBIS**. "Look up" re-runs the search for a row
(e.g. after fixing the address); "Look up all missing LLPGs" re-runs it for every blank row.

Existing databases are upgraded automatically on first start (new columns are added). Restart
`npm run dev` after pulling this change, because the connection is cached across hot reloads.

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
