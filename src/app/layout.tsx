import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";
import { Providers } from "./providers";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

const site = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(site),
  title: { default: "SettleDesk: supplier payments, verified on-chain", template: "%s · SettleDesk" },
  description: "Approve supplier invoices, pay them in tUSD8 from your own wallet, and let SettleDesk verify and reconcile every payment on QDay Aevum Testnet.",
  applicationName: "SettleDesk",
  openGraph: { type: "website", siteName: "SettleDesk", title: "SettleDesk: supplier payments, verified on-chain",
    description: "Approve invoices, pay in tUSD8, reconcile automatically on QDay Aevum Testnet." },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = { themeColor: "#191c1f", width: "device-width", initialScale: 1 };

export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <head>
        {/* Switzer display face (Indian Type Foundry, free license via Fontshare). Falls back to Inter. */}
        <link rel="preconnect" href="https://api.fontshare.com" />
        <link rel="stylesheet" href="https://api.fontshare.com/v2/css?f[]=switzer@400,500,600&display=swap" />
      </head>
      <body className="min-h-screen font-sans antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
