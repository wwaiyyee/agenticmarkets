"use client";

import { useState, useEffect } from "react";
import { useAccount } from "wagmi";
import Link from "next/link";

interface InvestigationStatus {
  investigationId: string;
  state: string;
  tokenSymbol: string;
  tokenAddress: string;
  chainId: number;
  reports: {
    market?: { status: string; riskScore?: number; reasoning?: string };
    security?: { status: string; riskScore?: number; reasoning?: string };
    liquidity?: { status: string; riskScore?: number; reasoning?: string };
    redteam?: { status: string; riskScore?: number; reasoning?: string };
    simulation?: { status: string; riskScore?: number; reasoning?: string };
    decision?: { status: string; riskScore?: number; reasoning?: string };
  };
  policy?: {
    decision: "APPROVE" | "REVIEW" | "REJECT";
    score: number;
    reasons: string[];
  };
  completedStages: string[];
  errors: string[];
  userApprovedAt?: string;
  userRejectedAt?: string;
}

export default function WorkflowPage() {
  const { isConnected } = useAccount();
  const [tokenSymbol, setTokenSymbol] = useState("SAUCE");
  const [tokenAddress, setTokenAddress] = useState("0.0.1183558");
  const [chainId, setChainId] = useState<296 | 11155111>(296);
  
  const [investigationId, setInvestigationId] = useState<string | null>(null);
  const [status, setStatus] = useState<InvestigationStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  const [consentToAudit, setConsentToAudit] = useState(false);
  const [consentToExecution, setConsentToExecution] = useState(false);

  // Poll for status updates
  useEffect(() => {
    if (!investigationId) return;
    
    const poll = async () => {
      try {
        const res = await fetch(`/api/investigations/${investigationId}/status`);
        if (res.ok) {
          const data = await res.json();
          setStatus(data);
          
          // Stop polling if completed or error
          if (data.state === "COMPLETED" || data.state === "ERROR") {
            return;
          }
        }
      } catch (err) {
        console.error("Poll error:", err);
      }
    };
    
    poll(); // Initial poll
    const interval = setInterval(poll, 2000); // Poll every 2 seconds
    
    return () => clearInterval(interval);
  }, [investigationId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isConnected) {
      setError("Please connect your wallet first");
      return;
    }
    
    setLoading(true);
    setError(null);
    setStatus(null);
    
    try {
      const res = await fetch("/api/investigations/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tokenSymbol,
          tokenAddress,
          chainId,
        }),
      });
      
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to submit investigation");
      }
      
      const data = await res.json();
      setInvestigationId(data.investigationId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit");
    } finally {
      setLoading(false);
    }
  };

  const handleApprove = async () => {
    if (!investigationId) return;
    
    setLoading(true);
    setError(null);
    
    try {
      const res = await fetch(`/api/investigations/${investigationId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          consentToAudit,
          consentToExecution,
        }),
      });
      
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to approve");
      }
      
      const data = await res.json();
      alert(data.message);
      
      // Refresh status
      const statusRes = await fetch(`/api/investigations/${investigationId}/status`);
      if (statusRes.ok) {
        setStatus(await statusRes.json());
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to approve");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="container mx-auto p-6 max-w-4xl">
      <div className="mb-6">
        <Link href="/" className="text-blue-600 hover:underline">← Back to Home</Link>
      </div>
      
      <h1 className="text-3xl font-bold mb-6">Complete Investigation Workflow</h1>
      
      {!isConnected && (
        <div className="bg-yellow-50 border border-yellow-200 rounded p-4 mb-6">
          <p className="text-yellow-800">Please connect your wallet to start an investigation.</p>
        </div>
      )}
      
      {/* Submit Form */}
      {!investigationId && (
        <form onSubmit={handleSubmit} className="bg-white rounded-lg border p-6 mb-6">
          <h2 className="text-xl font-semibold mb-4">1. Submit Trade Investigation</h2>
          
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium mb-1">Network</label>
              <select
                value={chainId}
                onChange={(e) => setChainId(Number(e.target.value) as 296 | 11155111)}
                className="w-full border rounded px-3 py-2"
              >
                <option value={296}>Hedera Testnet</option>
                <option value={11155111}>Ethereum Sepolia</option>
              </select>
            </div>
            
            <div>
              <label className="block text-sm font-medium mb-1">Token Symbol</label>
              <input
                type="text"
                value={tokenSymbol}
                onChange={(e) => setTokenSymbol(e.target.value)}
                className="w-full border rounded px-3 py-2"
                placeholder="SAUCE"
              />
            </div>
            
            <div>
              <label className="block text-sm font-medium mb-1">Token Address</label>
              <input
                type="text"
                value={tokenAddress}
                onChange={(e) => setTokenAddress(e.target.value)}
                className="w-full border rounded px-3 py-2"
                placeholder="0.0.1183558"
              />
            </div>
            
            <button
              type="submit"
              disabled={loading || !isConnected}
              className="w-full bg-blue-600 text-white rounded px-4 py-2 font-medium hover:bg-blue-700 disabled:opacity-50"
            >
              {loading ? "Submitting..." : "Start Investigation"}
            </button>
          </div>
          
          {error && (
            <div className="mt-4 bg-red-50 border border-red-200 rounded p-3 text-red-800 text-sm">
              {error}
            </div>
          )}
        </form>
      )}
      
      {/* Investigation Progress */}
      {investigationId && status && (
        <div className="space-y-6">
          {/* Status Card */}
          <div className="bg-white rounded-lg border p-6">
            <h2 className="text-xl font-semibold mb-4">2. Agent Analysis Progress</h2>
            
            <div className="mb-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-medium">Investigation ID:</span>
                <span className="text-sm font-mono text-gray-600">{investigationId}</span>
              </div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-medium">State:</span>
                <span className={`text-sm font-semibold ${
                  status.state === "COMPLETED" ? "text-green-600" :
                  status.state === "ERROR" ? "text-red-600" :
                  "text-blue-600"
                }`}>
                  {status.state}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">Token:</span>
                <span className="text-sm">{status.tokenSymbol} ({status.tokenAddress})</span>
              </div>
            </div>
            
            {/* Agent Reports */}
            <div className="space-y-3">
              {["market", "security", "liquidity", "redteam", "simulation", "decision"].map((agent) => {
                const report = status.reports[agent as keyof typeof status.reports];
                const completed = status.completedStages.includes(agent);
                
                return (
                  <div key={agent} className="border rounded p-3">
                    <div className="flex items-center justify-between">
                      <span className="font-medium capitalize">{agent} Agent</span>
                      <span className={`text-sm ${
                        report ? "text-green-600" : completed ? "text-yellow-600" : "text-gray-400"
                      }`}>
                        {report ? "✓ Complete" : completed ? "In Progress" : "Pending"}
                      </span>
                    </div>
                    {report && (
                      <div className="mt-2 text-sm text-gray-600">
                        <div>Status: {report.status}</div>
                        <div>Risk Score: {report.riskScore ?? "N/A"}</div>
                        <div className="mt-1 text-xs">{report.reasoning?.substring(0, 150)}...</div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            
            {status.errors.length > 0 && (
              <div className="mt-4 bg-red-50 border border-red-200 rounded p-3">
                <div className="font-medium text-red-800 mb-1">Errors:</div>
                {status.errors.map((err, i) => (
                  <div key={i} className="text-sm text-red-700">{err}</div>
                ))}
              </div>
            )}
          </div>
          
          {/* Policy Decision */}
          {status.policy && (
            <div className="bg-white rounded-lg border p-6">
              <h2 className="text-xl font-semibold mb-4">3. Policy Decision</h2>
              
              <div className={`text-lg font-bold mb-2 ${
                status.policy.decision === "APPROVE" ? "text-green-600" :
                status.policy.decision === "REJECT" ? "text-red-600" :
                "text-yellow-600"
              }`}>
                {status.policy.decision}
              </div>
              
              <div className="mb-2">
                <span className="text-sm font-medium">Risk Score: </span>
                <span className="text-sm">{status.policy.score}/100</span>
              </div>
              
              {status.policy.reasons.length > 0 && (
                <div className="mt-3">
                  <div className="text-sm font-medium mb-1">Reasons:</div>
                  <ul className="text-sm text-gray-600 list-disc list-inside">
                    {status.policy.reasons.map((reason, i) => (
                      <li key={i}>{reason}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
          
          {/* Approval Section */}
          {status.state === "COMPLETED" && !status.userApprovedAt && !status.userRejectedAt && (
            <div className="bg-white rounded-lg border p-6">
              <h2 className="text-xl font-semibold mb-4">4. Review and Approve</h2>
              
              <div className="space-y-3 mb-4">
                <label className="flex items-center">
                  <input
                    type="checkbox"
                    checked={consentToAudit}
                    onChange={(e) => setConsentToAudit(e.target.checked)}
                    className="mr-2"
                  />
                  <span className="text-sm">I consent to recording this decision on Hedera Consensus Service (HCS)</span>
                </label>
                
                <label className="flex items-center">
                  <input
                    type="checkbox"
                    checked={consentToExecution}
                    onChange={(e) => setConsentToExecution(e.target.checked)}
                    className="mr-2"
                  />
                  <span className="text-sm">I consent to execution if policy approves (requires transaction guards)</span>
                </label>
              </div>
              
              <button
                onClick={handleApprove}
                disabled={loading || !consentToAudit}
                className="w-full bg-green-600 text-white rounded px-4 py-2 font-medium hover:bg-green-700 disabled:opacity-50"
              >
                {loading ? "Approving..." : "Approve Investigation"}
              </button>
              
              {error && (
                <div className="mt-4 bg-red-50 border border-red-200 rounded p-3 text-red-800 text-sm">
                  {error}
                </div>
              )}
            </div>
          )}
          
          {status.userApprovedAt && (
            <div className="bg-green-50 border border-green-200 rounded p-4">
              <div className="font-semibold text-green-800">✓ Investigation Approved</div>
              <div className="text-sm text-green-700">Approved at: {new Date(status.userApprovedAt).toLocaleString()}</div>
            </div>
          )}
          
          {status.userRejectedAt && (
            <div className="bg-red-50 border border-red-200 rounded p-4">
              <div className="font-semibold text-red-800">✗ Investigation Rejected</div>
              <div className="text-sm text-red-700">Rejected at: {new Date(status.userRejectedAt).toLocaleString()}</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
