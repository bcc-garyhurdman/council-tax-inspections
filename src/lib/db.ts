import "server-only";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { hashPassword } from "./password";

const DB_PATH =
  process.env.DATABASE_PATH ?? path.join(process.cwd(), "data", "council-tax.db");

declare global {
  var __councilTaxDb: DatabaseSync | undefined;
}

/** Single shared connection (kept on globalThis so dev hot-reloads don't open new ones). */
export function getDb(): DatabaseSync {
  if (!globalThis.__councilTaxDb) {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
    const db = new DatabaseSync(DB_PATH);
    db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    migrate(db);
    seed(db);
    globalThis.__councilTaxDb = db;
  }
  return globalThis.__councilTaxDb;
}

/** Run a set of statements atomically. */
export function transaction<T>(fn: (db: DatabaseSync) => T): T {
  const db = getDb();
  db.exec("BEGIN");
  try {
    const result = fn(db);
    db.exec("COMMIT");
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

function migrate(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
      full_name     TEXT NOT NULL,
      role          TEXT NOT NULL CHECK (role IN ('inspector', 'council_tax')),
      password_hash TEXT NOT NULL,
      created_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS submissions (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      reference           TEXT UNIQUE,
      submitted_by        INTEGER NOT NULL REFERENCES users(id),
      submitted_at        TEXT NOT NULL DEFAULT (datetime('now')),
      status              TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'processed')),
      processed_by        INTEGER REFERENCES users(id),
      processed_at        TEXT,

      street_reference    TEXT,
      building_name       TEXT,
      postcode            TEXT NOT NULL,
      property_start_date TEXT NOT NULL,
      control_admin_unit  TEXT,
      planning_reference  TEXT,
      inspector_name      TEXT NOT NULL,
      bar_to_be_issued    TEXT NOT NULL CHECK (bar_to_be_issued IN ('Y', 'N')),
      bar_text            TEXT,
      rbis_notes          TEXT,
      rbis_property_notes TEXT
    );

    CREATE TABLE IF NOT EXISTS submission_properties (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      submission_id       INTEGER NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
      line_no             INTEGER NOT NULL,
      building_number     TEXT,
      sub_building        TEXT,
      llpg_reference      TEXT,
      liability_party_pin TEXT,
      liable_party_names  TEXT,
      property_occupied   TEXT NOT NULL CHECK (property_occupied IN ('Y', 'N')),
      void_charge         TEXT NOT NULL CHECK (void_charge IN ('Y', 'N')),
      provisional_band    TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_props_submission ON submission_properties(submission_id);
    CREATE INDEX IF NOT EXISTS idx_submissions_status ON submissions(status);
  `);

  // Row-level workflow + LLPG lookup columns (added after the first release, so applied additively).
  const cols = new Set(
    (db.prepare("PRAGMA table_info(submission_properties)").all() as { name: string }[]).map(
      (c) => c.name,
    ),
  );
  const add = (name: string, ddl: string) => {
    if (!cols.has(name)) db.exec(`ALTER TABLE submission_properties ADD COLUMN ${name} ${ddl}`);
  };
  // none | pending | found | not_found | error | manual
  add("lookup_status", "TEXT NOT NULL DEFAULT 'none'");
  add("lookup_note", "TEXT");
  add("matched_address", "TEXT");
  add("usrn", "TEXT");
  // incomplete | complete | submitted
  add("row_status", "TEXT NOT NULL DEFAULT 'incomplete'");
  add("completed_at", "TEXT");
  add("rbis_submitted_at", "TEXT");
  add("rbis_submitted_by", "INTEGER REFERENCES users(id)");
  db.exec("CREATE INDEX IF NOT EXISTS idx_props_row_status ON submission_properties(row_status)");
}

/** POC only: create one demo user per role on first run. */
function seed(db: DatabaseSync) {
  const { count } = db.prepare("SELECT COUNT(*) AS count FROM users").get() as { count: number };
  if (count > 0) return;

  const password = process.env.SEED_PASSWORD ?? "ChangeMe123!";
  const insert = db.prepare(
    "INSERT INTO users (username, full_name, role, password_hash) VALUES (?, ?, ?, ?)",
  );
  insert.run("inspector", "Demo Inspector", "inspector", hashPassword(password));
  insert.run("counciltax", "Demo Council Tax Officer", "council_tax", hashPassword(password));
}
