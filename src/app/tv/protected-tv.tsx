import { redirect } from "next/navigation";
import { getAuthorizedSession } from "@/lib/access";
import { isAuthEnabled } from "@/lib/authorization";
import TvInterface from "./tv-interface";

export default async function ProtectedTv({
  initialMovieId,
}: {
  initialMovieId?: string;
}) {
  const session = await getAuthorizedSession();
  const authEnabled = isAuthEnabled();
  if (authEnabled && !session) redirect("/login");
  return (
    <TvInterface authEnabled={authEnabled} initialMovieId={initialMovieId} />
  );
}
