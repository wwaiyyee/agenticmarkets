/* eslint-disable @typescript-eslint/no-unused-vars */
import type { ENSService } from '@/shared/interfaces';
import type { AgentIdentity, AgentReport, SignedReport } from '@/shared/types';
import { agentRoles } from '@/lib/agentRoles';

/**
 * Stub ENS Service - Used until Person 2 (FY) delivers real implementation
 * Logs warnings and returns consistent mock data
 */
export class StubENSService implements ENSService {
  async discoverAgents(): Promise<AgentIdentity[]> {
    console.warn('⚠️  STUB: Using mock ENS service - real identities not yet available');
    
    return agentRoles.map((role, index) => ({
      ensName: `${role.id}.aura.eth`,
      role: role.id as AgentIdentity['role'],
      capabilities: [role.focus],
      version: '1.0.0',
      signingAddress: `0x${(index + 1).toString(16).padStart(40, '0')}`,
      resolverAddress: `0xSTUB_RESOLVER_${index}`,
      chainId: 11155111, // Sepolia
      resolvedAtBlock: '0',
      blockHash: `0xSTUB_BLOCK_${index}`,
      provenance: 'TEST_FIXTURE' as const
    }));
  }
  
  async resolveAgent(name: string): Promise<AgentIdentity> {
    console.warn(`⚠️  STUB: Resolving agent ${name} with mock data`);
    
    const agents = await this.discoverAgents();
    const agent = agents.find(a => a.ensName === name);
    
    if (!agent) {
      throw new Error(`Agent ${name} not found in mock roster`);
    }
    
    return agent;
  }
  
  async signReport(report: AgentReport): Promise<SignedReport> {
    console.warn(`⚠️  STUB: Mock-signing report for ${report.role} agent`);
    
    // Create a deterministic fake hash based on report content
    const reportContent = JSON.stringify({
      role: report.role,
      riskScore: report.riskScore,
      timestamp: report.evidence[0]?.observedAt
    });
    const reportHash = `0x${Buffer.from(reportContent).toString('hex').slice(0, 64)}`;
    
    return {
      report,
      reportHash,
      predictionHash: undefined,
      nonce: Date.now().toString(),
      eip712Domain: {
        name: 'AURA',
        version: '1',
        chainId: 11155111,
        verifyingContract: '0x0000000000000000000000000000000000000000'
      },
      signature: `0xSTUB_SIG_${report.role}_${Date.now()}`
    };
  }
  
   
  async verifySignature(report: SignedReport, _identity: AgentIdentity): Promise<boolean> {
    console.warn('⚠️  STUB: Mock signature verification always returns true');
    
    // In stub mode, we just check if signature exists
    return !!report.signature && report.signature.startsWith('0xSTUB_SIG');
  }
  
  async resolveAgentAt(name: string, block: string): Promise<AgentIdentity> {
    console.warn(`⚠️  STUB: Historical resolution for ${name} at block ${block} - returning current mock`);
    
    // For stub, just return current
    return this.resolveAgent(name);
  }
}

// Export singleton instance
export const stubENSService = new StubENSService();
