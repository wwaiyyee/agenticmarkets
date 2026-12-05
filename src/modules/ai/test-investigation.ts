/**
 * Test the full LangGraph investigation workflow
 * 
 * Run: npx tsx src/modules/ai/test-investigation.ts
 */

import { runInvestigation } from './agents/investigation-graph';

async function testInvestigation() {
  try {
    // Test with WETH (wrapped ETH)
    const result = await runInvestigation(
      'ETH',
      '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', // WETH on Ethereum mainnet
      1
    );

    // Print final report
    console.log('\n╔════════════════════════════════════════════════════════╗');
    console.log('║                    FINAL REPORT                        ║');
    console.log('╚════════════════════════════════════════════════════════╝\n');

    if (result.marketReport) {
      console.log('📈 MARKET ANALYSIS:');
      console.log(`   Recommendation: ${result.marketReport.recommendation}`);
      console.log(`   Confidence: ${result.marketReport.confidence}%`);
      console.log(`   Risk: ${result.marketReport.riskScore}/100`);
      console.log(`   ${result.marketReport.reasoning}\n`);
    }

    if (result.securityReport) {
      console.log('🔒 SECURITY ANALYSIS:');
      console.log(`   Recommendation: ${result.securityReport.recommendation}`);
      console.log(`   Confidence: ${result.securityReport.confidence}%`);
      console.log(`   Risk: ${result.securityReport.riskScore}/100`);
      console.log(`   ${result.securityReport.reasoning}\n`);
    }

    if (result.liquidityReport) {
      console.log('💧 LIQUIDITY ANALYSIS:');
      console.log(`   Recommendation: ${result.liquidityReport.recommendation}`);
      console.log(`   Confidence: ${result.liquidityReport.confidence}%`);
      console.log(`   Risk: ${result.liquidityReport.riskScore}/100`);
      console.log(`   ${result.liquidityReport.reasoning}\n`);
    }

    if (result.decisionReport) {
      console.log('═══════════════════════════════════════════════════════');
      console.log('🎯 FINAL DECISION:');
      console.log(`   ${result.decisionReport.recommendation}`);
      console.log(`   Overall Confidence: ${result.decisionReport.confidence}%`);
      console.log(`   Overall Risk: ${result.decisionReport.riskScore}/100`);
      console.log('\n   Reasoning:');
      console.log(`   ${result.decisionReport.reasoning}`);
      console.log('═══════════════════════════════════════════════════════\n');
    }

    if (result.errors.length > 0) {
      console.log('⚠️  ERRORS:');
      result.errors.forEach(err => console.log(`   - ${err}`));
      console.log('');
    }

    // Summary metrics
    console.log('📊 METRICS:');
    console.log(`   Current Price: $${result.currentPrice?.toFixed(2) || 'N/A'}`);
    console.log(`   Pool Liquidity: $${result.poolLiquidity?.toLocaleString() || 'N/A'}`);
    console.log(`   24h Volume: $${result.volume24h?.toLocaleString() || 'N/A'}`);
    console.log(`   Contract Verified: ${result.contractVerified ?? 'Unknown'}`);
    console.log('');

  } catch (error) {
    console.error('❌ Investigation failed:', error);
    if (error instanceof Error) {
      console.error('Stack:', error.stack);
    }
    process.exit(1);
  }
}

// Run test
testInvestigation();
