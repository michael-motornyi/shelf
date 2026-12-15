import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getAuthorizedSession } from "@/lib/access";
import { isAuthEnabled } from "@/lib/authorization";
import TvInterface from "./tv-interface";

export const metadata: Metadata = {
  title: "Family movie shelf | TV",
  description: "Browse your family movie and TV collection on a television",
};

export default function TvPage() {
  return (
    <Suspense fallback={<main>Checking access...</main>}>
      <ProtectedTv />
    </Suspense>
  );
}

async function ProtectedTv() {
  const session = await getAuthorizedSession();
  const authEnabled = isAuthEnabled();
  if (authEnabled && !session) redirect("/login");
  return <TvInterface authEnabled={authEnabled} />;
}
