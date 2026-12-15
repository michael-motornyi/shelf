import type { Metadata } from "next";
import { Suspense } from "react";
import ProtectedTv from "../../protected-tv";

export const metadata: Metadata = {
  title: "Title details | Family movie shelf",
};

export default function TvMoviePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<main>Checking access...</main>}>
      <TvMovie params={params} />
    </Suspense>
  );
}

async function TvMovie({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProtectedTv initialMovieId={id} />;
}
