import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "StudyCite — study with exact citations",
  description:
    "Upload PDFs and lecture videos, ask questions, and get answers where every claim links to its exact source: PDF page + highlight, or video timestamp.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
