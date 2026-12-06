"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import Image from "next/image";
import { NavbarLink } from "./NavbarLink";
import { ConnectWallet } from "./ConnectWallet";

const navigation: { href: string; label: string }[] = [
  { href: "/", label: "Investigation" },
  { href: "/agents", label: "Agents" },
  { href: "/history", label: "History" },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const update = () => setCompact(window.scrollY > 100);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);
  return (
    <>
      <header className="app-header" data-compact={compact}>
        <a className="skip-link" href="#main-content">Skip to content</a>
        <div className="header-inner">
          <Link className="brand" href="/" aria-label="AURA home"><Image className="brand-logo" src="/Logo.svg" width={44} height={44} alt="" priority /><span>AURA</span></Link>
          <nav className="primary-nav" aria-label="Main navigation">
            {navigation.map(item => <NavbarLink key={item.href} href={item.href} label={item.label} active={pathname === item.href} />)}
          </nav>
          <div className="header-wallet"><ConnectWallet /></div>
        </div>
      </header>
      <main className="workspace" id="main-content" tabIndex={-1}>{children}</main>
      <footer className="app-footer"><span>AURA <span className="footer-divider">/</span> Evidence before execution.</span><span>Testnet environment</span></footer>
    </>
  );
}
