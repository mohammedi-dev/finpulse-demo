import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/Providers";
import { AppShell } from "@/components/AppShell";
import { getRuntimeInfo } from "@/lib/runtime-info";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-jakarta",
  display: "swap",
  weight: ["400", "500", "600", "700"],
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
  display: "swap",
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "FinPulse — Personal Finance, Healthcare & Wealth",
  description:
    "Private Dutch personal finance, FBTO eigen risico healthcare tracker, and Trade Republic wealth dashboard.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "FinPulse",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#07080B",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const runtime = getRuntimeInfo();
  return (
    <html lang="en" className={`${plusJakarta.variable} ${jetbrainsMono.variable} dark`}>
      <body className="min-h-screen bg-[#07080B] font-sans text-slate-50 antialiased selection:bg-indigo-500/25 selection:text-white">
        <Providers>
          <AppShell storageLabel={runtime.storageLabel} demoMode={runtime.demoMode}>
            {children}
          </AppShell>
        </Providers>
      </body>
    </html>
  );
}
