GRANT SELECT ON TABLE public."TelegramUpdate" TO service_role;

CREATE FUNCTION public.save_telegram_screenshot(
  p_update_id text,
  p_screenshot_id text,
  p_image_url text,
  p_category text,
  p_status text,
  p_movie_id text,
  p_title text,
  p_release_year integer,
  p_media_type text
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public."TelegramUpdate" (id)
  VALUES (p_update_id)
  ON CONFLICT (id) DO NOTHING;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF p_screenshot_id IS NOT NULL THEN
    INSERT INTO public."Screenshot" (id, "imageUrl", category, status)
    VALUES (p_screenshot_id, p_image_url, p_category, p_status::public."ScreenshotStatus");

    IF p_title IS NOT NULL THEN
      INSERT INTO public."MovieItem" (id, "screenshotId", title, "releaseYear", "mediaType")
      VALUES (p_movie_id, p_screenshot_id, p_title, p_release_year, p_media_type::public."MediaType");
    END IF;
  END IF;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.save_telegram_screenshot(text, text, text, text, text, text, text, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_telegram_screenshot(text, text, text, text, text, text, text, integer, text) TO service_role;
NOTIFY pgrst, 'reload schema';
