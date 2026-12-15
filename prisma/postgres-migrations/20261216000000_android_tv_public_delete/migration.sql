-- Temporary anonymous access until TV authentication is available.
GRANT DELETE ON TABLE "MovieItem" TO anon;

CREATE POLICY "Anonymous TV can delete movies"
  ON "MovieItem" FOR DELETE TO anon USING (true);

NOTIFY pgrst, 'reload schema';
