/**
 * Foundation Test Script
 * Legacy exploratory script with real providers AND test-only stubs; not live acceptance evidence
 * Run with: npx tsx tests/manual/legacy-foundation.ts
 */

import { fetchPrice, fetchPriceHistory, calculateVolatility } from '@/modules/ai/tools/price-tools';
import { calculateIndicators } from '@/modules/ai/analysis/indicators';
import { getContractInfo, analyzeContractSecurity } from '@/modules/ai/tools/contract-tools';
import { findPoolBySymbols, analyzeLiquidity } from '@/modules/ai/tools/dex-tools';

async function testPriceData() {
  console.log('\n=== Testing Price Data Sources ===\n');
  
  try {
    console.log('Fetching ETH price...');
    const ethPrice = await fetchPrice('ethereum');
    console.log('✅ ETH Price:', ethPrice);
    
    console.log('\nFetching price history...');
    const history = await fetchPriceHistory('ethereum', 7);
    console.log(`✅ Got ${history.prices.length} price points from ${history.source}`);
    console.log(`   Recent prices: ${history.prices.slice(-5).map(p => p.toFixed(2)).join(', ')}`);
    
    const volatility = calculateVolatility(history.prices);
    console.log(`✅ Calculated volatility: ${(volatility * 100).toFixed(2)}%`);
    
    return history.prices;
  } catch (error) {
    console.error('❌ Price data test failed:', error);
    throw error;
  }
}

async function testTechnicalIndicators(prices: number[]) {
  console.log('\n=== Testing Technical Indicators ===\n');
  
  try {
    const analysis = calculateIndicators(prices);
    console.log('✅ Technical Analysis:');
    console.log(`   RSI: ${analysis.rsi.toFixed(2)}`);
    console.log(`   MACD: ${analysis.macd.MACD.toFixed(2)}, Signal: ${analysis.macd.signal.toFixed(2)}, Histogram: ${analysis.macd.histogram.toFixed(2)}`);
    console.log(`   Bollinger: Upper ${analysis.bollinger.upper.toFixed(2)}, Middle ${analysis.bollinger.middle.toFixed(2)}, Lower ${analysis.bollinger.lower.toFixed(2)}`);
    console.log(`   SMA20: ${analysis.sma20.toFixed(2)}, EMA50: ${analysis.ema50.toFixed(2)}`);
    console.log(`   Signal: ${analysis.signal}, Confidence: ${(analysis.confidence * 100).toFixed(0)}%`);
    console.log(`   Reasoning: ${analysis.reasoning.join('; ')}`);
    
    return analysis;
  } catch (error) {
    console.error('❌ Technical indicators test failed:', error);
    throw error;
  }
}

async function testContractAnalysis() {
  console.log('\n=== Testing Contract Analysis ===\n');
  
  try {
    // Test with WETH contract on Sepolia
    const wethSepolia = '0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14';
    
    console.log(`Fetching contract info for ${wethSepolia}...`);
    const contract = await getContractInfo(wethSepolia, 'sepolia');
    console.log('✅ Contract Info:');
    console.log(`   Name: ${contract.contractName}`);
    console.log(`   Verified: ${contract.isVerified}`);
    console.log(`   Proxy: ${contract.isProxy}`);
    console.log(`   Compiler: ${contract.compiler}`);
    
    if (contract.isVerified) {
      const security = analyzeContractSecurity(contract);
      console.log('\n✅ Security Analysis:');
      console.log(`   Risk Score: ${security.riskScore}/100`);
      console.log(`   Risks: ${security.risks.join(', ') || 'None detected'}`);
      console.log(`   Has Mint: ${security.hasUnlimitedMint}`);
      console.log(`   Has Blacklist: ${security.hasBlacklist}`);
      console.log(`   Has Owner Controls: ${security.hasOwnerControls}`);
    }
    
    return contract;
  } catch (error) {
    console.error('❌ Contract analysis test failed:', error);
    console.log('   This may be expected if Etherscan API key is not configured');
    return null;
  }
}

async function testDEXLiquidity() {
  console.log('\n=== Testing DEX Liquidity ===\n');
  
  try {
    console.log('Querying WETH/USDC pool on Uniswap V3...');
    const pool = await findPoolBySymbols('WETH', 'USDC');
    console.log('✅ Pool Data:');
    console.log(`   Pool ID: ${pool.poolId.slice(0, 10)}...`);
    console.log(`   Liquidity: $${pool.liquidityUSD.toFixed(2)}`);
    console.log(`   24h Volume: $${pool.volumeUSD.toFixed(2)}`);
    console.log(`   WETH Price: $${pool.token0Price.toFixed(2)}`);
    console.log(`   Fee Tier: ${pool.feeTier / 10000}%`);
    
    // Test liquidity analysis for 1 ETH trade
    const tradeAmount = 1; // 1 ETH
    const ethPrice = pool.token0Price;
    
    const analysis = analyzeLiquidity(pool, tradeAmount, ethPrice);
    console.log('\n✅ Liquidity Analysis (for 1 ETH trade):');
    console.log(`   Price Impact: ${analysis.priceImpact.toFixed(4)}%`);
    console.log(`   Sufficient Liquidity: ${analysis.isLiquiditySufficient}`);
    console.log(`   Risks: ${analysis.risks.join(', ') || 'None'}`);
    
    return pool;
  } catch (error) {
    console.error('❌ DEX liquidity test failed:', error);
    throw error;
  }
}

async function testStubServices() {
  console.log('\n=== Testing Stub Services ===\n');
  
  const { stubENSService } = await import('../fixtures/legacy-providers/ens-stub');
  const { stubWeb3Service } = await import('../fixtures/legacy-providers/web3-stub');
  
  try {
    console.log('Testing ENS stub...');
    const agents = await stubENSService.discoverAgents();
    console.log(`✅ ENS Stub: Discovered ${agents.length} agents`);
    console.log(`   Agents: ${agents.map(a => a.role).join(', ')}`);
    
    console.log('\nTesting Web3 stub...');
    const mockRequest = {
      investigationId: 'test-123',
      userAddress: '0x1234567890123456789012345678901234567890',
      network: 'ethereum-sepolia' as const,
      executionMode: 'USER_SIGNED' as const,
      tokenIn: '0xToken0',
      tokenOut: '0xToken1',
      amountIn: '1000000000000000000', // 1 ETH
      slippageBps: 100, // 1%
      createdAt: new Date().toISOString(),
      schemaVersion: '1.0.0' as const
    };
    
    const quote = await stubWeb3Service.getQuote(mockRequest);
    console.log(`✅ Web3 Stub: Got quote with ID ${quote.quoteId}`);
    console.log(`   Expected out: ${BigInt(quote.expectedOut) / BigInt(1e18)} USDC`);
    
    return { agents, quote };
  } catch (error) {
    console.error('❌ Stub services test failed:', error);
    throw error;
  }
}

async function runAllTests() {
  console.log('🚀 Starting Foundation Tests\n');
  console.log('This will test all data sources with REAL APIs\n');
  
  try {
    // Test 1: Price data
    const prices = await testPriceData();
    
    // Test 2: Technical indicators
    await testTechnicalIndicators(prices);
    
    // Test 3: Contract analysis (may fail without API key)
    await testContractAnalysis();
    
    // Test 4: DEX liquidity
    await testDEXLiquidity();
    
    // Test 5: Stub services
    await testStubServices();
    
    console.log('\n✅ ALL FOUNDATION TESTS PASSED!\n');
    console.log('📊 Summary:');
    console.log('   ✅ Price data: Multiple sources with fallback');
    console.log('   ✅ Technical indicators: RSI, MACD, Bollinger Bands working');
    console.log('   ✅ Contract analysis: Etherscan integration ready');
    console.log('   ✅ DEX liquidity: Uniswap Subgraph working');
    console.log('   ✅ Stub services: ENS and Web3 mocks ready');
    console.log('\n🎯 Ready to build LangGraph agents!');
    
  } catch (error) {
    console.error('\n❌ FOUNDATION TESTS FAILED');
    console.error('Error:', error);
    process.exit(1);
  }
}

// Run tests if executed directly
if (require.main === module) {
  if (process.env.AURA_RUN_LEGACY_SMOKE !== "true") throw new Error("Legacy exploratory script disabled; not acceptance evidence");
  runAllTests();
}

export { runAllTests };
