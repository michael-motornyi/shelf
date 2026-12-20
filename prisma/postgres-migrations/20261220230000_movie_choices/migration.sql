CREATE TABLE public."MovieChoice" (
  id text PRIMARY KEY,
  "screenshotId" text NOT NULL REFERENCES public."Screenshot"(id) ON DELETE CASCADE,
  title text NOT NULL,
  candidates jsonb NOT NULL
);
REVOKE ALL ON TABLE public."MovieChoice" FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public."MovieChoice" TO service_role;

CREATE FUNCTION public.save_telegram_movie_choice(
  p_update_id text,
  p_choice_id text,
  p_movie jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  choice public."MovieChoice"%ROWTYPE;
  outcome text;
BEGIN
  INSERT INTO public."TelegramUpdate" (id) VALUES (p_update_id)
  ON CONFLICT (id) DO NOTHING;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('status', 'duplicate');
  END IF;

  SELECT * INTO choice FROM public."MovieChoice" WHERE id = p_choice_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('status', 'expired');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.jsonb_array_elements(choice.candidates) AS candidate(value)
    WHERE (candidate.value->>'tmdbId')::integer = (p_movie->>'tmdbId')::integer
      AND candidate.value->>'mediaType' = p_movie->>'mediaType'
  ) THEN
    RAISE EXCEPTION 'Invalid movie choice';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public."MovieItem" AS current_movie
    WHERE current_movie."mediaType" = (p_movie->>'mediaType')::public."MediaType"
      AND (
        current_movie."tmdbId" = (p_movie->>'tmdbId')::integer
        OR (
          current_movie."tmdbId" IS NULL AND EXISTS (
            SELECT 1 FROM pg_catalog.jsonb_array_elements_text(p_movie->'aliases') AS alias(title)
            WHERE pg_catalog.lower(pg_catalog.btrim(current_movie.title)) =
              pg_catalog.lower(pg_catalog.btrim(alias.title))
          )
        )
      )
  ) THEN
    outcome := 'existing';
  ELSE
    INSERT INTO public."MovieItem" (id, "screenshotId", "tmdbId", title, "releaseYear", "mediaType")
    VALUES (
      p_movie->>'id', choice."screenshotId", (p_movie->>'tmdbId')::integer,
      p_movie->>'title', (p_movie->>'releaseYear')::integer,
      (p_movie->>'mediaType')::public."MediaType"
    )
    ON CONFLICT ("tmdbId", "mediaType") DO NOTHING;
    outcome := CASE WHEN FOUND THEN 'added' ELSE 'existing' END;
  END IF;
  DELETE FROM public."MovieChoice" WHERE id = p_choice_id;
  RETURN pg_catalog.jsonb_build_object('status', outcome);
END;
$$;

REVOKE ALL ON FUNCTION public.save_telegram_movie_choice(text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_telegram_movie_choice(text, text, jsonb) TO service_role;
NOTIFY pgrst, 'reload schema';
