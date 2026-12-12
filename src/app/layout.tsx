import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "./globals.css";
import { SwRegister } from "@/components/sw-register";

export const metadata: Metadata = {
  title: "Al-Hameed Nexus",
  description: "Intelligent Construction Management",
  manifest: "/manifest.webmanifest",
  icons: { icon: [{ url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" }, { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }], apple: "/icons/apple-touch-icon.png" },
};
export const viewport: Viewport = { themeColor: "#f06422", width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await headers(); // opt every page into per-request rendering so Next can stamp the CSP nonce on its scripts
  return (
    <html lang="en">
      <body>
        <a href="#main" className="sr-only z-50 rounded-lg bg-white px-4 py-2 text-sm font-medium text-accent-ink shadow focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Skip to main content</a>
        {children}
        <SwRegister />
      </body>
    </html>
  );
}
