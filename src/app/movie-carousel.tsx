"use client";

import { ChevronLeft, ChevronRight, Film, X } from "lucide-react";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { StreamingBadges } from "./streaming-badges";

type Gallery =
  | { status: "loading" }
  | { status: "ready"; images: string[] }
  | { status: "unavailable"; message: string };

export function MovieCarousel({
  id,
  title,
  netflixWatchUrl,
  filmixUrl,
  uaflixUrl,
  megogoUrl,
}: {
  id: string;
  title: string;
  netflixWatchUrl: string | null;
  filmixUrl: string | null;
  uaflixUrl: string | null;
  megogoUrl: string | null;
}) {
  const [gallery, setGallery] = useState<Gallery>({ status: "loading" });
  const [index, setIndex] = useState(0);
  const [failedImages, setFailedImages] = useState<string[]>([]);
  const viewer = useRef<HTMLDialogElement>(null);
  const viewerImage = useRef<HTMLDivElement>(null);
  const expandButton = useRef<HTMLButtonElement>(null);
  const [viewing, setViewing] = useState(false);
  const [viewerFailed, setViewerFailed] = useState(false);
  const [viewerLoaded, setViewerLoaded] = useState(false);
  const [aspectRatio, setAspectRatio] = useState(16 / 9);

  useEffect(() => {
    const controller = new AbortController();
    async function loadImages() {
      try {
        const response = await fetch(`/api/movies/${id}/images`, {
          signal: controller.signal,
        });
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) {
          setGallery({
            status: "unavailable",
            message: data.error || "Unable to load images.",
          });
        } else if (data.images.length === 0) {
          setGallery({
            status: "unavailable",
            message: "No matching images found.",
          });
        } else {
          setGallery({ status: "ready", images: data.images });
        }
      } catch {
        if (!controller.signal.aborted) {
          setGallery({
            status: "unavailable",
            message: "Unable to load images.",
          });
        }
      }
    }
    void loadImages();
    return () => controller.abort();
  }, [id]);

  const images = gallery.status === "ready" ? gallery.images : [];
  const image = images[index];

  function changeImage(direction: number) {
    setIndex(
      (current) => (current + direction + images.length) % images.length,
    );
    setViewerFailed(false);
    setViewerLoaded(false);
    viewerImage.current?.scrollTo(0, 0);
  }

  return (
    <section className="movie-carousel" aria-label={`${title} image gallery`}>
      <div className="carousel-image" style={{ aspectRatio }}>
        {image && !failedImages.includes(image) ? (
          <button
            ref={expandButton}
            type="button"
            className="carousel-expand"
            aria-label={`View ${title} image ${index + 1} full size`}
            onClick={() => {
              setViewerFailed(false);
              setViewerLoaded(false);
              setViewing(true);
              viewer.current?.showModal();
            }}
          >
            <Image
              key={image}
              src={image}
              alt={`${title} image ${index + 1}`}
              fill
              sizes="(max-width: 900px) 100vw, 900px"
              onLoad={(event) =>
                setAspectRatio(
                  event.currentTarget.naturalWidth /
                    event.currentTarget.naturalHeight,
                )
              }
              onError={() => setFailedImages((current) => [...current, image])}
            />
          </button>
        ) : (
          <div className="poster-placeholder">
            {gallery.status === "loading" ? (
              <>
                <span className="spinner" />
                <span>Loading images...</span>
              </>
            ) : (
              <>
                <Film size={28} aria-hidden="true" />
                <span>
                  {gallery.status === "unavailable"
                    ? gallery.message
                    : "Image could not be loaded."}
                </span>
              </>
            )}
          </div>
        )}
      </div>
      {images.length > 0 && (
        <ImageControls
          index={index}
          count={images.length}
          onChange={changeImage}
        />
      )}
      <StreamingBadges
        netflixWatchUrl={netflixWatchUrl}
        filmixUrl={filmixUrl}
        uaflixUrl={uaflixUrl}
        megogoUrl={megogoUrl}
        linked
      />
      <dialog
        ref={viewer}
        className="image-viewer"
        aria-label={`${title} full-size image`}
        onClose={() => {
          setViewing(false);
          expandButton.current?.focus();
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.currentTarget.close();
          } else if (
            images.length > 1 &&
            (event.key === "ArrowLeft" || event.key === "ArrowRight")
          ) {
            event.preventDefault();
            changeImage(event.key === "ArrowLeft" ? -1 : 1);
          }
        }}
      >
        <div className="image-viewer-header">
          <span>
            {title} - {index + 1} / {images.length}
          </span>
          <button
            type="button"
            className="image-viewer-close"
            aria-label="Close full-size image"
            onClick={() => viewer.current?.close()}
          >
            <X size={24} />
          </button>
        </div>
        <div ref={viewerImage} className="image-viewer-image">
          <div className="image-viewer-frame" style={{ aspectRatio }}>
            {viewing && !viewerFailed && !viewerLoaded && (
              <output>Loading full-size image...</output>
            )}
            {viewing &&
              image &&
              (viewerFailed ? (
                <p role="alert">Full-size image could not be loaded.</p>
              ) : (
                <Image
                  key={image}
                  src={image}
                  alt={`${title} full-size image ${index + 1}`}
                  fill
                  unoptimized
                  onLoad={(event) => {
                    setViewerLoaded(true);
                    setAspectRatio(
                      event.currentTarget.naturalWidth /
                        event.currentTarget.naturalHeight,
                    );
                  }}
                  onError={() => setViewerFailed(true)}
                />
              ))}
          </div>
        </div>
        {viewing && (
          <ImageControls
            index={index}
            count={images.length}
            onChange={changeImage}
          />
        )}
      </dialog>
    </section>
  );
}

function ImageControls({
  index,
  count,
  onChange,
}: {
  index: number;
  count: number;
  onChange: (direction: number) => void;
}) {
  return (
    <div className="carousel-controls">
      <button
        type="button"
        aria-label="Previous image"
        disabled={count === 1}
        onClick={() => onChange(-1)}
      >
        <ChevronLeft size={20} />
      </button>
      <output aria-live="polite">
        {index + 1} / {count}
      </output>
      <button
        type="button"
        aria-label="Next image"
        disabled={count === 1}
        onClick={() => onChange(1)}
      >
        <ChevronRight size={20} />
      </button>
    </div>
  );
}
