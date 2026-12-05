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

export default function DemoPage() {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<InvestigationResult | null>(null);
  const [tokenAddress, setTokenAddress] = useState('0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2');

  const runInvestigation = async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/investigate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tokenSymbol: 'ETH',
          tokenAddress,
          chainId: 1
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

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-purple-900 to-slate-900 p-8">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="text-center mb-12">
          <h1 className="text-5xl font-bold text-white mb-4">
            🤖 AURA AI Agent System
          </h1>
          <p className="text-xl text-purple-200">
            4 Specialized Agents • Real Market Data • Independent Decision Making
          </p>
        </div>

        {/* Input */}
        <div className="bg-white/10 backdrop-blur-lg rounded-2xl p-8 mb-8 border border-purple-500/30">
          <div className="flex gap-4">
            <input
              type="text"
              value={tokenAddress}
              onChange={(e) => setTokenAddress(e.target.value)}
              placeholder="Token Contract Address"
              className="flex-1 px-4 py-3 rounded-lg bg-white/10 border border-purple-500/50 text-white placeholder-purple-300/50 focus:outline-none focus:border-purple-400"
            />
            <button
              onClick={runInvestigation}
              disabled={loading}
              className="px-8 py-3 bg-gradient-to-r from-purple-600 to-pink-600 text-white rounded-lg font-semibold hover:from-purple-700 hover:to-pink-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
            >
              {loading ? '🔍 Investigating...' : '🚀 Run Investigation'}
            </button>
          </div>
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
