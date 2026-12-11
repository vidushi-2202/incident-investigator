import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Incident Investigator",
  description: "An AI agent that investigates production incidents, finds the root cause, and asks a human before acting.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
