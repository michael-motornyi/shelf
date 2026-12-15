import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getAuthorizedSession } from "@/lib/access";
import { isAuthConfigured, isAuthEnabled } from "@/lib/authorization";
import { logIn } from "../auth-actions";

type Props = { searchParams: Promise<{ error?: string }> };

export default function LoginPage({ searchParams }: Props) {
  return (
    <Suspense fallback={<main>Checking access...</main>}>
      <Login searchParams={searchParams} />
    </Suspense>
  );
}

async function Login({ searchParams }: Props) {
  const session = await getAuthorizedSession();
  if (!isAuthEnabled() || session) redirect("/");
  const { error } = await searchParams;
  const configured = isAuthConfigured();
  return (
    <main className="login-page">
      <section className="login-card">
        <h1>Family movie shelf</h1>
        <p>
          Sign in with an authorized Google account to open your movie vault.
        </p>
        {!configured ? (
          <p role="alert">
            Authentication needs setup. Set AUTH_SECRET, AUTH_GOOGLE_ID,
            AUTH_GOOGLE_SECRET, and AUTH_ALLOWED_EMAILS in the server
            environment, then restart Family movie shelf. Access stays blocked
            until setup is complete.
          </p>
        ) : error ? (
          <p role="alert">
            {error === "AccessDenied"
              ? "This Google account is not authorized. Try an account on the owner's email allowlist."
              : "Google sign-in could not be completed. Try again or contact the Family movie shelf owner."}
          </p>
        ) : null}
        <form action={logIn}>
          <button type="submit" className="add-button" disabled={!configured}>
            Continue with Google
          </button>
        </form>
      </section>
    </main>
  );
}
