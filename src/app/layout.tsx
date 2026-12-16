import type { Metadata } from "next";
import Script from "next/script";
import "@fontsource-variable/montserrat";
import "./globals.css";

export const metadata: Metadata = {
  title: "Movie Shelf",
  description: "Your family's movie and TV collection",
  icons: {
    icon: "/icon-rect.png",
    apple: "/icon-circle.png",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased" suppressHydrationWarning>
      <body className="min-h-full flex flex-col">
        <Script id="theme-init" strategy="beforeInteractive">
          {`try {
            var theme = localStorage.getItem("screenmind-theme");
            if (theme === "light" || theme === "dark") {
              document.documentElement.dataset.theme = theme;
            }
          } catch {}`}
        </Script>
        {children}
      </body>
    </html>
  );
}
