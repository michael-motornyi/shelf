-- The TV app is deliberately anonymous until Supabase Auth is added.
ALTER TABLE "MovieItem" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "MovieItem" FROM anon;
GRANT SELECT ("id", "title", "releaseYear", "mediaType", "watched", "tmdbId", "createdAt")
  ON TABLE "MovieItem" TO anon;
GRANT UPDATE ("watched") ON TABLE "MovieItem" TO anon;

CREATE POLICY "Anonymous TV can read movies"
  ON "MovieItem" FOR SELECT TO anon USING (true);
CREATE POLICY "Anonymous TV can update watched status"
  ON "MovieItem" FOR UPDATE TO anon USING (true) WITH CHECK (true);

CREATE FUNCTION public.tv_access_ready() RETURNS boolean
  LANGUAGE sql STABLE SECURITY INVOKER AS $$ SELECT true $$;
REVOKE ALL ON FUNCTION public.tv_access_ready() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tv_access_ready() TO anon;
NOTIFY pgrst, 'reload schema';
