import type { Metadata } from "next";
import { Suspense } from "react";
import ProtectedTv from "./protected-tv";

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
