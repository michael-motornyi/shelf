import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getAuthorizedSession } from "@/lib/access";
import { isAuthEnabled } from "@/lib/authorization";
import Vault from "./vault";

export default function Home() {
  return (
    <Suspense fallback={<main>Checking access...</main>}>
      <ProtectedVault />
    </Suspense>
  );
}

async function ProtectedVault() {
  const session = await getAuthorizedSession();
  const authEnabled = isAuthEnabled();
  if (authEnabled && !session) redirect("/login");
  return <Vault authEnabled={authEnabled} />;
}
