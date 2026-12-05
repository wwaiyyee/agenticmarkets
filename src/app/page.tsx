import Link from "next/link";
import { ConnectWallet } from "@/components/ConnectWallet";

export default function Home() {
  return (
    <main className="shell">
      <header className="header">
        <Link className="brand" href="/">AURA<span>TESTNET</span></Link>
        <span className="header-note">Ethereum Sepolia · Hedera Testnet</span>
      </header>
      <section className="intro">
        <p className="eyebrow">WALLET FOUNDATION</p>
        <h1>Your wallet.<br />Your connection.</h1>
        <p>Connect your MetaMask wallet to get started on Ethereum Sepolia or Hedera Testnet.</p>
      </section>
      <ConnectWallet />
    </main>
  );
}
