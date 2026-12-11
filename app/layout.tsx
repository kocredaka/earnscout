import "./globals.css";
import type { ReactNode } from "react";

export const metadata = {
  title: "EarnScout — free-opportunity agent",
  description:
    "An AI agent that hunts, verifies and ranks free ($0 capital) earning opportunities and finishes with a checkable action plan.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
