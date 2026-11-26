import Link from "next/link";
import { getCurrentUser, ROLE_LABELS } from "@/lib/session";
import { logout } from "./actions";

export async function UserNav() {
  const user = await getCurrentUser();
  if (!user) return null;

  return (
    <nav className="user-nav" aria-label="Main">
      {user.role === "inspector" && <Link href="/submit">New return</Link>}
      <Link href="/submissions">
        {user.role === "inspector" ? "My returns" : "All returns"}
      </Link>
      {user.role === "council_tax" && <Link href="/rows">Property rows</Link>}
      <span className="user-badge">
        {user.name}
        <span className="user-role">{ROLE_LABELS[user.role]}</span>
      </span>
      <form action={logout}>
        <button type="submit" className="link-button">
          Sign out
        </button>
      </form>
    </nav>
  );
}
