import type { Metadata, Viewport } from "next";
import { Figtree, Geist_Mono } from "next/font/google";
import "./globals.css";
import { SITE_NAME, SITE_URL } from "@/lib/site";

const sans = Figtree({ subsets: ["latin"], variable: "--font-sans" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: SITE_NAME,
  // Google Search Console's "HTML tag" method: paste only the content value.
  verification: { google: process.env.GOOGLE_SITE_VERIFICATION || undefined },
  title: { default: "Askwarrant: AI answers from your company documents", template: "%s · Askwarrant" },
  description: "Permission-aware document Q&A. Every answer is cited, every source respects access rules, and it says “I don't know” when it should.",
};
export const viewport: Viewport = { colorScheme: "light", themeColor: "#f5f2ed" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
