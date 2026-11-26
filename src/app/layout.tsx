import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CutZero — Local-First Browser Video Editor",
  description:
    "Zero-subscription, hardware-accelerated browser video editor powered by WebCodecs — no watermarks, no cloud uploads.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark h-full">
      <body className="h-full overflow-hidden bg-zinc-950 text-zinc-100 antialiased">
        {children}
      </body>
    </html>
  );
}
