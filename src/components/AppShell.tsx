"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { ConnectWallet } from "./ConnectWallet";
import { Icon, type IconName } from "./Icon";

const navigation: { href: string; label: string; icon: IconName }[] = [
  { href: "/", label: "Investigate", icon: "search" },
  { href: "/agents", label: "Agents", icon: "agents" },
  { href: "/history", label: "History", icon: "history" },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <>
      <header className="app-header">
        <a className="skip-link" href="#main-content">Skip to content</a>
        <div className="header-inner">
          <Link className="brand" href="/" aria-label="AURA home"><span className="brand-mark"><Icon name="layers" size={23} /></span>AURA</Link>
          <nav className="primary-nav" aria-label="Main navigation">
            {navigation.map(item => <Link key={item.href} href={item.href} aria-current={pathname === item.href ? "page" : undefined}><Icon name={item.icon} size={17} />{item.label}</Link>)}
          </nav>
          <div className="header-wallet"><span className="network-badge"><span>ℏ</span>Hedera Testnet</span><ConnectWallet /></div>
        </div>
      </header>
      <main className="workspace" id="main-content" tabIndex={-1}>{children}</main>
      <footer className="app-footer"><span>AURA <span className="footer-divider">/</span> Evidence before execution.</span><span>Testnet environment</span></footer>
    </>
  );
}
