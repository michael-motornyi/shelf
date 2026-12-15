import { handlers } from "@/auth";
import { isAuthConfigured, isAuthEnabled } from "@/lib/authorization";

function unavailable() {
  return Response.json(
    {
      error: isAuthEnabled()
        ? "Authentication is not configured. Contact the Family movie shelf owner."
        : "Google sign-in is currently disabled.",
    },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}

export const GET: typeof handlers.GET = async (request) =>
  isAuthEnabled() && isAuthConfigured() ? handlers.GET(request) : unavailable();

export const POST: typeof handlers.POST = async (request) =>
  isAuthEnabled() && isAuthConfigured()
    ? handlers.POST(request)
    : unavailable();
