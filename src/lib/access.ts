import { connection } from "next/server";
import { auth } from "@/auth";
import {
  isAllowedEmail,
  isAuthConfigured,
  isAuthEnabled,
} from "@/lib/authorization";

export async function getAuthorizedSession() {
  await connection();
  if (!isAuthEnabled() || !isAuthConfigured()) return null;
  const session = await auth();
  return isAllowedEmail(session?.user?.email) ? session : null;
}

export async function requireApiAccess(request: Request) {
  if (isAuthEnabled()) {
    if (!isAuthConfigured()) {
      return Response.json(
        {
          error:
            "Authentication is not configured. Contact the Family movie shelf owner.",
        },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (!(await getAuthorizedSession())) {
      return Response.json(
        { error: "Sign in with an authorized Google account to continue." },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
    }
  }
  if (!["GET", "HEAD", "OPTIONS"].includes(request.method)) {
    const origin = request.headers.get("origin");
    const expectedOrigin = new URL(process.env.AUTH_URL || request.url).origin;
    if (origin !== expectedOrigin) {
      return Response.json(
        { error: "Cross-origin requests are not allowed." },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }
  }
  return null;
}
