export function NetflixBadge({ href }: { href?: string }) {
  const content = (
    <>
      <span className="sr-only">Available on Netflix in Ukraine</span>
      <svg
        width="24"
        height="24"
        viewBox="0 0 24 24"
        fill="#E50914"
        aria-hidden="true"
      >
        <path d="m5.398 0 8.348 23.602c2.346.059 4.856.398 4.856.398L10.113 0H5.398zm8.489 0v9.172l4.715 13.33V0h-4.715zM5.398 1.5V24c1.873-.225 2.81-.312 4.715-.398V14.83L5.398 1.5z" />
      </svg>
    </>
  );

  return href ? (
    <a
      className="netflix-badge"
      href={href}
      target="_blank"
      rel="noreferrer"
      title="Available on Netflix in Ukraine (opens in a new tab)"
    >
      {content}
    </a>
  ) : (
    <span className="netflix-badge" title="Available on Netflix in Ukraine">
      {content}
    </span>
  );
}
