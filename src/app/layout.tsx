import type { Metadata } from "next";
import type { ReactNode } from "react";
import localFont from "next/font/local";
import { Providers } from "@/components/Providers";
import { AppShell } from "@/components/AppShell";
import "./globals.css";

const inter = localFont({ src: "../../public/fonts/inter-variable.ttf", variable: "--font-inter", display: "swap", weight: "100 900" });
const sourceSerif = localFont({ src: "../../public/fonts/source-serif-4-variable.ttf", variable: "--font-source-serif", display: "swap", weight: "200 900" });

export const metadata: Metadata = {
  title: "AURA",
  description: "Multi-agent DeFi investigation and accountability on testnet.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en" className={`${inter.variable} ${sourceSerif.variable}`}><body><Providers><AppShell>{children}</AppShell></Providers></body></html>;
}
