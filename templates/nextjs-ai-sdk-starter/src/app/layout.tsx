import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Chartpatch + Vercel AI SDK Starter",
  description:
    "Row-free chart generation with two-tool authorization, replay-leak protection, and automatic repair.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
