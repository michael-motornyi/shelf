import type { ImgHTMLAttributes } from "react";

type Props = ImgHTMLAttributes<HTMLImageElement> & {
  alt: string;
  fill?: boolean;
};

export default function Image({ alt, fill, style, ...props }: Props) {
  return (
    // biome-ignore lint/performance/noImgElement: This bundle does not use the Next.js image server.
    <img
      {...props}
      alt={alt}
      style={
        fill
          ? {
              position: "absolute",
              height: "100%",
              width: "100%",
              inset: 0,
              ...style,
            }
          : style
      }
    />
  );
}
