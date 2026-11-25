import { Suspense } from "react";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in – Inspection returns" };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <div className="narrow">
      <h1>Sign in</h1>
      <p className="lede">
        This service is for authorised building inspectors and Council Tax team members only.
      </p>
      <Suspense fallback={<LoginForm next="/" />}>
        <LoginFormWithNext searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function LoginFormWithNext({
  searchParams,
}: {
  searchParams: PageProps<"/login">["searchParams"];
}) {
  const { next } = await searchParams;
  return <LoginForm next={typeof next === "string" ? next : "/"} />;
}
