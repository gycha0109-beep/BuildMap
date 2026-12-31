import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "BuildMap",
  description: "Decision Timeline for evolving projects",
  icons: { icon: [{ url: "/__buildmap-brand-icon.svg", type: "image/svg+xml" }, { url: "/__buildmap-brand-favicon-16.png", sizes: "16x16" }, { url: "/__buildmap-brand-favicon-32.png", sizes: "32x32" }] },
  openGraph: { title: "BuildMap", images: [{ url: "/__buildmap-brand-og.png", width: 1200, height: 630, alt: "BuildMap interlocking slabs identity" }] },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
