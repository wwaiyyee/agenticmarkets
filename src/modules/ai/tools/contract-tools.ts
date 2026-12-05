import axios from 'axios';

export interface ContractInfo {
  address: string;
  isVerified: boolean;
  isProxy: boolean;
  contractName: string;
  compiler: string;
  sourceCode: string;
  abi: string;
  implementation?: string;
}

export interface ContractSecurityAnalysis {
  risks: string[];
  riskScore: number;
  hasUnlimitedMint: boolean;
  hasBlacklist: boolean;
  hasPausable: boolean;
  hasOwnerControls: boolean;
  hasSelfDestruct: boolean;
  hasDelegateCall: boolean;
}

const ETHERSCAN_API_KEY = process.env.ETHERSCAN_API_KEY;

/**
 * Fetch contract source code from Etherscan
 */
export async function getContractInfo(address: string, network: 'mainnet' | 'sepolia' = 'sepolia'): Promise<ContractInfo> {
  if (!ETHERSCAN_API_KEY) {
    throw new Error('ETHERSCAN_API_KEY not configured');
  }
  
  const baseUrl = network === 'mainnet' 
    ? 'https://api.etherscan.io'
    : 'https://api-sepolia.etherscan.io';
  
  const response = await axios.get(
    `${baseUrl}/api?module=contract&action=getsourcecode&address=${address}&apikey=${ETHERSCAN_API_KEY}`,
    { timeout: 15000 }
  );
  
  if (response.data.status !== '1') {
    throw new Error(`Etherscan API error: ${response.data.message || 'Unknown error'}`);
  }
  
  const contract = response.data.result[0];
  
  if (!contract.SourceCode && contract.ABI === 'Contract source code not verified') {
    return {
      address,
      isVerified: false,
      isProxy: false,
      contractName: 'Unknown',
      compiler: 'Unknown',
      sourceCode: '',
      abi: ''
    };
  }
  
  return {
    address,
    isVerified: contract.SourceCode !== '',
    isProxy: contract.Proxy !== '0' && contract.Proxy !== '',
    contractName: contract.ContractName || 'Unknown',
    compiler: contract.CompilerVersion || 'Unknown',
    sourceCode: contract.SourceCode || '',
    abi: contract.ABI || '',
    implementation: contract.Implementation || undefined
  };
}

/**
 * Analyze contract for security risks
 * Returns deterministic risk assessment based on code patterns
 */
export function analyzeContractSecurity(contract: ContractInfo): ContractSecurityAnalysis {
  const risks: string[] = [];
  let riskScore = 20; // Base risk
  
  // Check 1: Unverified contract (highest risk)
  if (!contract.isVerified) {
    risks.push('unverified_contract');
    riskScore += 50;
  }
  
  // Check 2: Proxy pattern (can be upgraded)
  if (contract.isProxy) {
    risks.push('upgradeable_proxy');
    riskScore += 20;
  }
  
  // If no source code, can't do deeper analysis
  if (!contract.sourceCode) {
    return {
      risks,
      riskScore: Math.min(riskScore, 100),
      hasUnlimitedMint: false,
      hasBlacklist: false,
      hasPausable: false,
      hasOwnerControls: false,
      hasSelfDestruct: false,
      hasDelegateCall: false
    };
  }
  
  // Check 3: Unlimited mint function
  const hasMint = /function\s+mint\s*\(/i.test(contract.sourceCode);
  if (hasMint) {
    risks.push('unlimited_mint_capability');
    riskScore += 25;
  }
  
  // Check 4: Blacklist functionality
  const hasBlacklist = /blacklist|blocklist/i.test(contract.sourceCode);
  if (hasBlacklist) {
    risks.push('blacklist_function');
    riskScore += 30;
  }
  
  // Check 5: Pausable (owner can freeze transfers)
  const hasPausable = /pausable|pause\(\)|unpause\(\)/i.test(contract.sourceCode);
  if (hasPausable) {
    risks.push('pausable_transfers');
    riskScore += 15;
  }
  
  // Check 6: Owner controls
  const hasOwner = /onlyowner|ownable/i.test(contract.sourceCode);
  if (hasOwner) {
    risks.push('centralized_owner_control');
    riskScore += 15;
  }
  
  // Check 7: Self-destruct
  const hasSelfDestruct = /selfdestruct|suicide/i.test(contract.sourceCode);
  if (hasSelfDestruct) {
    risks.push('self_destruct_capability');
    riskScore += 50;
  }
  
  // Check 8: Delegatecall (can be dangerous)
  const hasDelegateCall = /delegatecall/i.test(contract.sourceCode);
  if (hasDelegateCall) {
    risks.push('delegatecall_usage');
    riskScore += 20;
  }
  
  // Check 9: No transfer restrictions (good sign)
  const hasTransferRestrictions = /require.*transfer|modifier.*transfer/i.test(contract.sourceCode);
  if (hasTransferRestrictions) {
    risks.push('complex_transfer_restrictions');
    riskScore += 10;
  }
  
  return {
    risks,
    riskScore: Math.min(riskScore, 100),
    hasUnlimitedMint: hasMint,
    hasBlacklist,
    hasPausable,
    hasOwnerControls: hasOwner,
    hasSelfDestruct,
    hasDelegateCall
  };
}

/**
 * Extract key functions from contract source
 */
export function extractKeyFunctions(sourceCode: string, limit: number = 15): string[] {
  if (!sourceCode) return [];
  
  const functionRegex = /function\s+(\w+)\s*\([^)]*\)\s*(public|external|private|internal)?/g;
  const matches = [...sourceCode.matchAll(functionRegex)];
  
  return matches
    .slice(0, limit)
    .map(m => m[1])
    .filter(name => name !== 'constructor');
}

/**
 * Check if address is a known token (heuristic)
 */
export function isLikelyToken(contract: ContractInfo): boolean {
  if (!contract.abi) return false;
  
  const abi = contract.abi.toLowerCase();
  
  // Check for ERC20 standard functions
  const hasTransfer = abi.includes('transfer');
  const hasBalanceOf = abi.includes('balanceof');
  const hasApprove = abi.includes('approve');
  
  return hasTransfer && hasBalanceOf && hasApprove;
}

// Wrapper for agents
export async function analyzeContract(address: string, chainId: number) {
  const network = chainId === 1 ? 'mainnet' : 'sepolia';
  try {
    const info = await getContractInfo(address, network);
    const analysis = analyzeContractSecurity(info);
    return {
      success: true,
      isVerified: info.isVerified,
      compilerVersion: info.compiler,
      isOptimized: undefined, // Not in ContractInfo
      warnings: analysis.risks
    };
  } catch (error) {
    return {
      success: false,
      isVerified: false,
      compilerVersion: undefined,
      isOptimized: undefined,
      warnings: [error instanceof Error ? error.message : 'Unknown error']
    };
  }
}
