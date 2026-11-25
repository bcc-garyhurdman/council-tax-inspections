import "server-only";
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getDb } from "./db";
import { verifyPassword } from "./password";

export const SESSION_COOKIE = "ct_session";
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // one working day

export type Role = "inspector" | "council_tax";

export type User = {
  id: number;
  username: string;
  name: string;
  role: Role;
};

export const ROLE_LABELS: Record<Role, string> = {
  inspector: "Building inspector",
  council_tax: "Council Tax team",
};

function hashToken(token: string) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/** Returns the user if the credentials are valid, otherwise null. */
export function authenticate(username: string, password: string): User | null {
  const row = getDb()
    .prepare("SELECT id, username, full_name, role, password_hash FROM users WHERE username = ?")
    .get(username) as
    | { id: number; username: string; full_name: string; role: Role; password_hash: string }
    | undefined;
  if (!row || !verifyPassword(password, row.password_hash)) return null;
  return { id: row.id, username: row.username, name: row.full_name, role: row.role };
}

export async function createSession(userId: number) {
  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const db = getDb();
  db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(Date.now());
  db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").run(
    hashToken(token),
    userId,
    expiresAt,
  );
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: new Date(expiresAt),
  });
}

export async function destroySession() {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    getDb().prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
  }
  store.delete(SESSION_COOKIE);
}

export async function getCurrentUser(): Promise<User | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  // The expiry check reads the clock, so it must only ever run at request time.
  await connection();
  const row = getDb()
    .prepare(
      `SELECT u.id, u.username, u.full_name, u.role
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .get(hashToken(token), Date.now()) as
    | { id: number; username: string; full_name: string; role: Role }
    | undefined;
  if (!row) return null;
  return { id: row.id, username: row.username, name: row.full_name, role: row.role };
}

/**
 * Authorisation check for pages, server actions and route handlers.
 * Redirects to login when signed out, and home when the role isn't allowed.
 */
export async function requireUser(roles?: Role[]): Promise<User> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (roles && !roles.includes(user.role)) redirect("/?denied=1");
  return user;
}
