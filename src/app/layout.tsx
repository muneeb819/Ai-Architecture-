import type { Metadata } from "next";
import type { ReactNode } from "react";
import Nav from "@/components/Nav";
import AuthGate from "@/components/AuthGate";
import "./globals.css";

export const metadata: Metadata = {
  title: "Atlas - Engineering Copilot for Voice Agent Console",
  description:
    "Ten specialist roles - architect, troubleshooter, VoIP/PBX technician, network & call-routing engineer, front-desk support, guardian, tester, operator, full-stack and AI - for the Voice Agent Console / VICIdial bridge.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-slate-950 text-slate-100 antialiased">
        <div className="flex min-h-screen flex-col md:flex-row">
          <Nav />
          <main className="min-w-0 flex-1 p-4 md:p-6">
            <AuthGate>{children}</AuthGate>
          </main>
        </div>
      </body>
    </html>
  );
}
