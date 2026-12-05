import "server-only";
import { loadHederaAnalysis } from "./hedera-analysis";
import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import { z } from "zod";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
import { AnalysisRequestSchema, validateObservations, type AnalysisRequest } from "./evidence";

/** Read-only provider integration. No signer, transaction builder or mainnet fallback. */
export async function loadLiveObservations(input: AnalysisRequest, signal: AbortSignal) {
  const request = AnalysisRequestSchema.parse(input);
  if (request.chainId === 296) return loadHederaAnalysis(request, signal);
  if (!process.env.SEPOLIA_RPC_URL || !process.env.ETHERSCAN_API_KEY) throw new Error("Sepolia RPC and explorer configuration required");
  const rpc = createPublicClient({ chain: sepolia, transport: http(process.env.SEPOLIA_RPC_URL, { timeout: 8000, retryCount: 0 }) });
  if (await rpc.getChainId() !== 11155111) throw new Error("RPC network mismatch");
  const block = await rpc.getBlock();
  const code = await rpc.getCode({ address: request.tokenAddress as `0x${string}`, blockNumber: block.number });
  if (!code || code === "0x") throw new Error("No token contract at selected Sepolia address");
  const url = new URL("https://api.etherscan.io/v2/api");
  url.search = new URLSearchParams({ chainid: "11155111", module: "contract", action: "getsourcecode", address: request.tokenAddress, apikey: process.env.ETHERSCAN_API_KEY }).toString();
  const response = await fetch(url, { signal, cache: "no-store" });
  if (!response.ok) throw new Error("Explorer unavailable");
  const text = await response.text();
  if (text.length > 2_000_000) throw new Error("Explorer response exceeds analysis limit");
  const parsed = z.object({ status: z.literal("1"), result: z.array(z.object({ SourceCode: z.string(), CompilerVersion: z.string(), Proxy: z.string().optional() })).min(1) }).parse(JSON.parse(text));
  const contract = parsed.result[0];
  const now = Date.now();
  const observations = { security: { chainId: 11155111 as const, tokenAddress: request.tokenAddress,
    source: "Etherscan V2 Sepolia + verified Sepolia RPC", observedAt: new Date(now).toISOString(), blockRef: `${block.number}:${block.hash}`,
    payloadDigest: sha256Hex(canonicalizeJson({ contract, code })), verified: contract.SourceCode.trim().length > 0,
    ...(contract.SourceCode.trim() ? { sourceCode: contract.SourceCode } : {}), ...(contract.CompilerVersion ? { compiler: contract.CompilerVersion } : {}),
    warnings: ["Explorer verification is not a security audit; bytecode/source equivalence and token permissions require further checks.", ...(contract.Proxy === "1" ? ["Upgradeable proxy reported; implementation and admin permissions need review."] : [])],
  } };
  return validateObservations(observations, request, now);
}

/** Native network facts are kept separate from trade-market observations:
 * a protocol fee conversion rate is not a DEX price/history or swap quote. */
export async function inspectHederaToken(input: AnalysisRequest) {
  const request = AnalysisRequestSchema.parse(input);
  if (request.chainId !== 296) return null;
  const native = request.tokenAddress === "HBAR";
  if (!native && !/^0\.0\.[1-9]\d*$/.test(request.tokenAddress)) return { status: "UNAVAILABLE", reason: "Use an HTS entity ID for Mirror Node metadata." };
  const path = native ? "network/exchangerate" : `tokens/${encodeURIComponent(request.tokenAddress)}`;
  const response = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/${path}`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!response.ok) return { status: "UNAVAILABLE", reason: `Testnet Mirror Node returned HTTP ${response.status}.` };
  const body: unknown = await response.json();
  const metadata = native ? z.object({ current_rate: z.object({ cent_equivalent: z.number().int().positive(), hbar_equivalent: z.number().int().positive(), expiration_time: z.number().int() }), timestamp: z.string() }).parse(body)
    : z.object({ token_id: z.string(), symbol: z.string(), decimals: z.string(), total_supply: z.string(), type: z.string(), deleted: z.boolean(), pause_status: z.string() }).parse(body);
  return { status: "RECEIVED", source: "Hedera Testnet Mirror Node", fetchedAt: new Date().toISOString(),
    note: native ? "Protocol exchange rate for network fees; not a DEX execution price, price history or evidence of swap liquidity." : "Observed HTS metadata; source verification and ERC-20 pattern checks are not applicable to native HTS controls.", metadata };
}
