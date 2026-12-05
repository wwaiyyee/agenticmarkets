'use client';

import { useState } from 'react';

interface AgentReport {
  role: string;
  recommendation: string;
  confidence: number;
  riskScore: number;
  reasoning: string;
}

interface InvestigationResult {
  tokenSymbol: string;
  tokenAddress: string;
  currentPrice?: number;
  poolLiquidity?: number;
  volume24h?: number;
  contractVerified?: boolean;
  marketReport?: AgentReport;
  securityReport?: AgentReport;
  liquidityReport?: AgentReport;
  decisionReport?: AgentReport;
  errors: string[];
}

interface Token {
  symbol: string;
  name: string;
  address?: string;
  tokenId?: string;
  network: 'hedera' | 'ethereum';
  logo?: string;
}

const HEDERA_TOKENS: Token[] = [
  {
    symbol: 'HBAR',
    name: 'Hedera',
    tokenId: '0.0.0',
    network: 'hedera',
    logo: '💎'
  },
  {
    symbol: 'SAUCE',
    name: 'SaucerSwap Token',
    tokenId: '0.0.456858',
    network: 'hedera',
    logo: '🍝'
  },
  {
    symbol: 'USDC',
    name: 'USD Coin (HTS)',
    tokenId: '0.0.731861',
    network: 'hedera',
    logo: '💵'
  },
  {
    symbol: 'KARATE',
    name: 'Karate Combat',
    tokenId: '0.0.731862',
    network: 'hedera',
    logo: '🥋'
  }
];

const ETHEREUM_TOKENS: Token[] = [
  {
    symbol: 'WETH',
    name: 'Wrapped Ether',
    address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    network: 'ethereum',
    logo: '⟠'
  },
  {
    symbol: 'USDC',
    name: 'USD Coin',
    address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    network: 'ethereum',
    logo: '💵'
  },
  {
    symbol: 'UNI',
    name: 'Uniswap',
    address: '0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984',
    network: 'ethereum',
    logo: '🦄'
  },
  {
    symbol: 'USDT',
    name: 'Tether USD',
    address: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
    network: 'ethereum',
    logo: '💲'
  }
];

export default function DemoPage() {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<InvestigationResult | null>(null);
  const [network, setNetwork] = useState<'hedera' | 'ethereum'>('hedera');
  const [selectedToken, setSelectedToken] = useState<Token>(HEDERA_TOKENS[0]);

  const runInvestigation = async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/investigate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tokenSymbol: selectedToken.symbol,
          tokenAddress: selectedToken.address || selectedToken.tokenId || '',
          chainId: network === 'hedera' ? 296 : 1,
          network
        })
      });
      const data = await response.json();
      setResult(data);
    } catch (error) {
      console.error('Investigation failed:', error);
    } finally {
      setLoading(false);
    }
  };

  const tokens = network === 'hedera' ? HEDERA_TOKENS : ETHEREUM_TOKENS;

  const handleNetworkChange = (newNetwork: 'hedera' | 'ethereum') => {
    setNetwork(newNetwork);
    const tokens = newNetwork === 'hedera' ? HEDERA_TOKENS : ETHEREUM_TOKENS;
    setSelectedToken(tokens[0]);
    setResult(null);
  };

  const handleTokenChange = (tokenSymbol: string) => {
    const token = tokens.find(t => t.symbol === tokenSymbol);
    if (token) {
      setSelectedToken(token);
      setResult(null);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-purple-900 to-slate-900 p-8">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="text-center mb-12">
          <h1 className="text-5xl font-bold text-white mb-4">
            🤖 AURA AI Agent System
          </h1>
          <p className="text-xl text-purple-200">
            Hedera-First • 4 Specialized Agents • Cross-Chain Analysis
          </p>
        </div>

        {/* Network & Token Selection */}
        <div className="bg-white/10 backdrop-blur-lg rounded-2xl p-8 mb-8 border border-purple-500/30">
          {/* Network Selector */}
          <div className="mb-6">
            <label className="block text-purple-200 text-sm font-semibold mb-3">
              Select Network
            </label>
            <div className="grid grid-cols-2 gap-4">
              <button
                onClick={() => handleNetworkChange('hedera')}
                className={`p-4 rounded-xl border-2 transition-all ${
                  network === 'hedera'
                    ? 'bg-purple-600 border-purple-400 shadow-lg shadow-purple-500/50'
                    : 'bg-white/5 border-purple-500/30 hover:border-purple-500/50'
                }`}
              >
                <div className="text-2xl mb-2">💎</div>
                <div className="text-white font-bold text-lg">Hedera Testnet</div>
                <div className="text-purple-300 text-sm">SaucerSwap • HTS Tokens</div>
                {network === 'hedera' && (
                  <div className="mt-2 text-xs text-green-400">✓ Primary Network</div>
                )}
              </button>
              
              <button
                onClick={() => handleNetworkChange('ethereum')}
                className={`p-4 rounded-xl border-2 transition-all ${
                  network === 'ethereum'
                    ? 'bg-blue-600 border-blue-400 shadow-lg shadow-blue-500/50'
                    : 'bg-white/5 border-purple-500/30 hover:border-purple-500/50'
                }`}
              >
                <div className="text-2xl mb-2">⟠</div>
                <div className="text-white font-bold text-lg">Ethereum Mainnet</div>
                <div className="text-purple-300 text-sm">Uniswap • ERC-20</div>
                {network === 'ethereum' && (
                  <div className="mt-2 text-xs text-yellow-400">⚠ Comparison Only</div>
                )}
              </button>
            </div>
          </div>

          {/* Token Selector */}
          <div className="mb-6">
            <label className="block text-purple-200 text-sm font-semibold mb-3">
              Select Token to Investigate
            </label>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {tokens.map((token) => (
                <button
                  key={token.symbol}
                  onClick={() => handleTokenChange(token.symbol)}
                  className={`p-4 rounded-xl border-2 transition-all text-left ${
                    selectedToken.symbol === token.symbol
                      ? 'bg-gradient-to-br from-purple-600 to-pink-600 border-purple-400 shadow-lg'
                      : 'bg-white/5 border-purple-500/30 hover:border-purple-500/50 hover:bg-white/10'
                  }`}
                >
                  <div className="text-2xl mb-1">{token.logo}</div>
                  <div className="text-white font-bold">{token.symbol}</div>
                  <div className="text-purple-300 text-xs truncate">{token.name}</div>
                  {network === 'hedera' && token.tokenId && (
                    <div className="text-purple-400 text-xs mt-1 font-mono">{token.tokenId}</div>
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* Selected Token Info */}
          <div className="bg-black/30 rounded-lg p-4 mb-6">
            <div className="flex items-center gap-4">
              <div className="text-4xl">{selectedToken.logo}</div>
              <div className="flex-1">
                <div className="text-white font-bold text-lg">{selectedToken.name}</div>
                <div className="text-purple-300 text-sm">
                  {network === 'hedera' 
                    ? `Token ID: ${selectedToken.tokenId}` 
                    : `Address: ${selectedToken.address?.slice(0, 10)}...${selectedToken.address?.slice(-8)}`
                  }
                </div>
              </div>
              <div className="text-right">
                <div className="text-purple-300 text-xs">Network</div>
                <div className={`font-bold ${
                  network === 'hedera' ? 'text-purple-400' : 'text-blue-400'
                }`}>
                  {network === 'hedera' ? 'Hedera' : 'Ethereum'}
                </div>
              </div>
            </div>
          </div>

          {/* Run Button */}
          <button
            onClick={runInvestigation}
            disabled={loading}
            className="w-full px-8 py-4 bg-gradient-to-r from-purple-600 to-pink-600 text-white rounded-xl font-bold text-lg hover:from-purple-700 hover:to-pink-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-lg hover:shadow-purple-500/50"
          >
            {loading ? '🔍 Investigating with 4 AI Agents...' : `🚀 Investigate ${selectedToken.symbol}`}
          </button>
        </div>

        {/* Results */}
        {result && (
          <div className="space-y-6">
            {/* Token Info */}
            <div className="bg-white/10 backdrop-blur-lg rounded-2xl p-6 border border-purple-500/30">
              <h2 className="text-2xl font-bold text-white mb-4">📊 Token Info</h2>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div>
                  <div className="text-purple-300 text-sm">Symbol</div>
                  <div className="text-white text-xl font-bold">{result.tokenSymbol}</div>
                </div>
                <div>
                  <div className="text-purple-300 text-sm">Price</div>
                  <div className="text-white text-xl font-bold">
                    ${result.currentPrice?.toFixed(2) || 'N/A'}
                  </div>
                </div>
                <div>
                  <div className="text-purple-300 text-sm">Liquidity</div>
                  <div className="text-white text-xl font-bold">
                    ${result.poolLiquidity ? (result.poolLiquidity / 1000).toFixed(0) + 'k' : 'N/A'}
                  </div>
                </div>
                <div>
                  <div className="text-purple-300 text-sm">Verified</div>
                  <div className={`text-xl font-bold ${result.contractVerified ? 'text-green-400' : 'text-red-400'}`}>
                    {result.contractVerified ? '✓ Yes' : '✗ No'}
                  </div>
                </div>
              </div>
            </div>

            {/* Agent Reports */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {/* Market Agent */}
              {result.marketReport && (
                <AgentCard
                  title="🔵 Market Agent"
                  subtitle="Ensemble Technical Indicators"
                  report={result.marketReport}
                  color="blue"
                />
              )}

              {/* Security Agent */}
              {result.securityReport && (
                <AgentCard
                  title="🟡 Security Agent"
                  subtitle="Risk Scoring Engine"
                  report={result.securityReport}
                  color="yellow"
                />
              )}

              {/* Liquidity Agent */}
              {result.liquidityReport && (
                <AgentCard
                  title="🟢 Liquidity Agent"
                  subtitle="AMM Slippage Math"
                  report={result.liquidityReport}
                  color="green"
                />
              )}
            </div>

            {/* Final Decision */}
            {result.decisionReport && (
              <div className="bg-gradient-to-r from-purple-900/50 to-pink-900/50 backdrop-blur-lg rounded-2xl p-8 border border-purple-500/50">
                <h2 className="text-3xl font-bold text-white mb-6">🎯 Final Decision</h2>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-6">
                  <div className="text-center">
                    <div className="text-purple-300 text-sm mb-2">Recommendation</div>
                    <div className={`text-4xl font-bold ${
                      result.decisionReport.recommendation === 'APPROVE' ? 'text-green-400' :
                      result.decisionReport.recommendation === 'REJECT' ? 'text-red-400' :
                      'text-yellow-400'
                    }`}>
                      {result.decisionReport.recommendation}
                    </div>
                  </div>
                  <div className="text-center">
                    <div className="text-purple-300 text-sm mb-2">Confidence</div>
                    <div className="text-4xl font-bold text-white">
                      {result.decisionReport.confidence}%
                    </div>
                  </div>
                  <div className="text-center">
                    <div className="text-purple-300 text-sm mb-2">Risk Score</div>
                    <div className={`text-4xl font-bold ${
                      result.decisionReport.riskScore < 30 ? 'text-green-400' :
                      result.decisionReport.riskScore < 70 ? 'text-yellow-400' :
                      'text-red-400'
                    }`}>
                      {result.decisionReport.riskScore}/100
                    </div>
                  </div>
                </div>
                <div className="bg-black/30 rounded-lg p-4">
                  <div className="text-purple-300 text-sm mb-2">Reasoning:</div>
                  <div className="text-white">{result.decisionReport.reasoning}</div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function AgentCard({ title, subtitle, report, color }: {
  title: string;
  subtitle: string;
  report: AgentReport;
  color: 'blue' | 'yellow' | 'green';
}) {
  const colorClasses = {
    blue: 'from-blue-900/50 to-blue-800/50 border-blue-500/30',
    yellow: 'from-yellow-900/50 to-yellow-800/50 border-yellow-500/30',
    green: 'from-green-900/50 to-green-800/50 border-green-500/30'
  };

  return (
    <div className={`bg-gradient-to-br ${colorClasses[color]} backdrop-blur-lg rounded-2xl p-6 border`}>
      <h3 className="text-xl font-bold text-white mb-1">{title}</h3>
      <p className="text-purple-300 text-sm mb-4">{subtitle}</p>
      
      <div className="space-y-3 mb-4">
        <div className="flex justify-between items-center">
          <span className="text-purple-300 text-sm">Recommendation:</span>
          <span className={`font-bold ${
            report.recommendation === 'APPROVE' ? 'text-green-400' :
            report.recommendation === 'REJECT' ? 'text-red-400' :
            'text-yellow-400'
          }`}>
            {report.recommendation}
          </span>
        </div>
        
        <div className="flex justify-between items-center">
          <span className="text-purple-300 text-sm">Confidence:</span>
          <span className="text-white font-bold">{report.confidence}%</span>
        </div>
        
        <div className="flex justify-between items-center">
          <span className="text-purple-300 text-sm">Risk Score:</span>
          <span className={`font-bold ${
            report.riskScore < 30 ? 'text-green-400' :
            report.riskScore < 70 ? 'text-yellow-400' :
            'text-red-400'
          }`}>
            {report.riskScore}/100
          </span>
        </div>
      </div>

      <div className="bg-black/30 rounded-lg p-3">
        <div className="text-purple-300 text-xs mb-1">Reasoning:</div>
        <div className="text-white text-sm line-clamp-3">{report.reasoning}</div>
      </div>
    </div>
  );
}
