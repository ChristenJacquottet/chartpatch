import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Chartpatch + assistant-ui Analytics Chat",
  description:
    "Zero-row conversational analytics with assistant-ui, local presentation edits, and replay-safe chart tool results.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
