export function tvMoviePath(id: string): string {
  return `/tv/movie/${encodeURIComponent(id)}`;
}

export function tvMovieId(pathname: string): string | null {
  const match = /^\/tv\/movie\/([^/]+)\/?$/.exec(pathname);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch (error) {
    if (error instanceof URIError) return null;
    throw error;
  }
}
