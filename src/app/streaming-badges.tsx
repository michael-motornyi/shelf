import Image from "next/image";
import { NetflixBadge } from "./netflix-badge";

export function StreamingBadges({
  netflixWatchUrl,
  filmixUrl,
  uaflixUrl,
  megogoUrl,
  netflixLabel,
  linked = false,
}: {
  netflixWatchUrl: string | null;
  filmixUrl: string | null;
  uaflixUrl: string | null;
  megogoUrl: string | null;
  netflixLabel?: string;
  linked?: boolean;
}) {
  if (!netflixWatchUrl && !filmixUrl && !uaflixUrl && !megogoUrl) return null;
  const providers = [
    {
      name: "Filmix",
      className: "filmix-badge",
      url: filmixUrl,
      image: "/sources/filmix.jpg",
    },
    {
      name: "UAFlix",
      className: "uaflix-badge",
      url: uaflixUrl,
      image: "/sources/uaflix.jpg",
    },
    {
      name: "MEGOGO",
      className: "megogo-badge",
      url: megogoUrl,
      image: "/sources/megogo.png",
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
            <Image src={provider.image} alt="" width={44} height={44} />
            <span className="streaming-badge-name" aria-hidden="true">
              {provider.name}
            </span>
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
