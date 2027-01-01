import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "PearlAI | AI judgment certification",
  description: "Define what good AI use means for your work, test your people against it, and certify the ones who pass.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">{children}</body>
    </html>
  );
}
