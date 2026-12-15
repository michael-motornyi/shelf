import { NetflixBadge } from "./netflix-badge";

export function StreamingBadges({
  netflixWatchUrl,
  filmixUrl,
  uaflixUrl,
  netflixLabel,
  linked = false,
}: {
  netflixWatchUrl: string | null;
  filmixUrl: string | null;
  uaflixUrl: string | null;
  netflixLabel?: string;
  linked?: boolean;
}) {
  if (!netflixWatchUrl && !filmixUrl && !uaflixUrl) return null;
  const providers = [
    {
      name: "Filmix",
      className: "filmix-badge",
      url: filmixUrl,
      path: "M5 0h15v5H10v5h8v5h-8v9H5z",
    },
    {
      name: "UAFlix",
      className: "uaflix-badge",
      url: uaflixUrl,
      path: "M4 0h5v15a3 3 0 0 0 6 0V0h5v15a8 8 0 0 1-16 0z",
    },
  ];
  return (
    <div className="streaming-badges">
      {netflixWatchUrl && (
        <NetflixBadge
          href={linked ? netflixWatchUrl : undefined}
          label={netflixLabel}
        />
      )}
      {providers.map((provider) => {
        if (!provider.url) return null;
        const content = (
          <>
            <span className="sr-only">Available on {provider.name}</span>
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d={provider.path} />
            </svg>
          </>
        );
        return linked ? (
          <a
            key={provider.name}
            className={provider.className}
            href={provider.url}
            target="_blank"
            rel="noreferrer"
            title={`Available on ${provider.name} (opens in a new tab)`}
          >
            {content}
          </a>
        ) : (
          <span
            key={provider.name}
            className={provider.className}
            title={`Available on ${provider.name}`}
          >
            {content}
          </span>
        );
      })}
    </div>
  );
}
