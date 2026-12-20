CREATE FUNCTION public.save_verified_telegram_screenshot(
  p_update_id text,
  p_screenshot_id text,
  p_image_url text,
  p_category text,
  p_status text,
  p_movies jsonb,
  p_choices jsonb DEFAULT '[]'::jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  movie jsonb;
  choice jsonb;
  added jsonb := '[]'::jsonb;
  existing jsonb := '[]'::jsonb;
  was_added boolean;
BEGIN
  INSERT INTO public."TelegramUpdate" (id)
  VALUES (p_update_id)
  ON CONFLICT (id) DO NOTHING;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('saved', false, 'added', added, 'existing', existing);
  END IF;

  IF p_screenshot_id IS NOT NULL THEN
    INSERT INTO public."Screenshot" (id, "imageUrl", category, status)
    VALUES (p_screenshot_id, p_image_url, p_category, p_status::public."ScreenshotStatus");

    FOR movie IN SELECT value FROM pg_catalog.jsonb_array_elements(p_movies) LOOP
      IF EXISTS (
        SELECT 1 FROM public."MovieItem" AS current_movie
        WHERE current_movie."mediaType" = (movie->>'mediaType')::public."MediaType"
          AND (
            current_movie."tmdbId" = (movie->>'tmdbId')::integer
            OR (
              current_movie."tmdbId" IS NULL
              AND EXISTS (
                SELECT 1 FROM pg_catalog.jsonb_array_elements_text(movie->'aliases') AS alias(title)
                WHERE pg_catalog.lower(pg_catalog.btrim(current_movie.title)) =
                  pg_catalog.lower(pg_catalog.btrim(alias.title))
              )
            )
          )
      ) THEN
        existing := existing || pg_catalog.jsonb_build_array(movie->>'title');
      ELSE
        INSERT INTO public."MovieItem" (id, "screenshotId", "tmdbId", title, "releaseYear", "mediaType")
        VALUES (
          movie->>'id', p_screenshot_id, (movie->>'tmdbId')::integer, movie->>'title',
          (movie->>'releaseYear')::integer, (movie->>'mediaType')::public."MediaType"
        )
        ON CONFLICT ("tmdbId", "mediaType") DO NOTHING;
        was_added := FOUND;
        IF was_added THEN
          added := added || pg_catalog.jsonb_build_array(movie->>'title');
        ELSE
          existing := existing || pg_catalog.jsonb_build_array(movie->>'title');
        END IF;
      END IF;
    END LOOP;
    FOR choice IN SELECT value FROM pg_catalog.jsonb_array_elements(p_choices) LOOP
      INSERT INTO public."MovieChoice" (id, "screenshotId", title, candidates)
      VALUES (choice->>'id', p_screenshot_id, choice->>'title', choice->'candidates');
    END LOOP;
  END IF;
  RETURN pg_catalog.jsonb_build_object('saved', true, 'added', added, 'existing', existing);
END;
$$;

REVOKE ALL ON FUNCTION public.save_verified_telegram_screenshot(text, text, text, text, text, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_verified_telegram_screenshot(text, text, text, text, text, jsonb, jsonb) TO service_role;
NOTIFY pgrst, 'reload schema';
