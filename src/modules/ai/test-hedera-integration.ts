/**
 * Test Hedera-first integration
 * Demonstrates SaucerSwap, Mirror Node, and cross-chain comparison
 */

import { fetchPrice, fetchCrossChainPrice } from './tools/price-tools';
import { getSaucerSwapPool, compareCrossChainLiquidity } from './tools/dex-tools';

async function testHederaIntegration() {
  console.log('='.repeat(80));
  console.log('🚀 HEDERA-FIRST INTEGRATION TEST');
  console.log('='.repeat(80));
  console.log();

  // Test 1: HBAR Price (Hedera native token)
  console.log('📊 Test 1: HBAR Price Discovery');
  console.log('-'.repeat(80));
  try {
    const hbarPrice = await fetchPrice('HBAR');
    console.log('✅ HBAR Price:');
    console.log(`   Price: $${hbarPrice.price.toFixed(6)}`);
    console.log(`   Source: ${hbarPrice.source}`);
    console.log(`   Network: ${hbarPrice.network || 'N/A'}`);
    console.log(`   Volume: $${hbarPrice.volume?.toLocaleString() || 'N/A'}`);
  } catch (error) {
    console.log('❌ HBAR price fetch failed:', error instanceof Error ? error.message : error);
  }
  console.log();

  // Test 2: SAUCE Token Price (SaucerSwap native token)
  console.log('📊 Test 2: SAUCE Token Price (SaucerSwap DEX token)');
  console.log('-'.repeat(80));
  try {
    const saucePrice = await fetchPrice('SAUCE');
    console.log('✅ SAUCE Price:');
    console.log(`   Price: $${saucePrice.price.toFixed(6)}`);
    console.log(`   Source: ${saucePrice.source}`);
    console.log(`   Network: ${saucePrice.network || 'N/A'}`);
  } catch (error) {
    console.log('❌ SAUCE price fetch failed:', error instanceof Error ? error.message : error);
  }
  console.log();

  // Test 3: Hedera Token ID format (0.0.xxxxx)
  console.log('📊 Test 3: Hedera Token ID Format (0.0.456858 = SAUCE)');
  console.log('-'.repeat(80));
  try {
    const tokenIdPrice = await fetchPrice('0.0.456858');
    console.log('✅ Token ID 0.0.456858 (SAUCE):');
    console.log(`   Price: $${tokenIdPrice.price.toFixed(6)}`);
    console.log(`   Source: ${tokenIdPrice.source}`);
    console.log(`   Network: ${tokenIdPrice.network || 'N/A'}`);
  } catch (error) {
    console.log('❌ Token ID price fetch failed:', error instanceof Error ? error.message : error);
  }
  console.log();

  // Test 4: Cross-chain price comparison
  console.log('📊 Test 4: Cross-Chain Price Comparison (USDC on Hedera vs Ethereum)');
  console.log('-'.repeat(80));
  try {
    const usdcComparison = await fetchCrossChainPrice('USDC');
    
    if (usdcComparison.hedera) {
      console.log('✅ Hedera (SaucerSwap):');
      console.log(`   Price: $${usdcComparison.hedera.price.toFixed(6)}`);
      console.log(`   Volume: $${usdcComparison.hedera.volume?.toLocaleString() || 'N/A'}`);
    } else {
      console.log('⚠️  Hedera: Not available');
    }
    
    if (usdcComparison.ethereum) {
      console.log('✅ Ethereum (Binance):');
      console.log(`   Price: $${usdcComparison.ethereum.price.toFixed(6)}`);
      console.log(`   Volume: $${usdcComparison.ethereum.volume?.toLocaleString() || 'N/A'}`);
    } else {
      console.log('⚠️  Ethereum: Not available');
    }
    
    if (usdcComparison.arbitrage) {
      console.log('\n💰 Arbitrage Opportunity:');
      console.log(`   Spread: $${usdcComparison.arbitrage.spread.toFixed(6)} (${usdcComparison.arbitrage.spreadPercent.toFixed(2)}%)`);
      console.log(`   Recommendation: ${usdcComparison.arbitrage.recommendation}`);
    }
  } catch (error) {
    console.log('❌ Cross-chain comparison failed:', error instanceof Error ? error.message : error);
  }
  console.log();

  // Test 5: SaucerSwap Pool Liquidity
  console.log('📊 Test 5: SaucerSwap Pool Data');
  console.log('-'.repeat(80));
  try {
    const hbarPool = await getSaucerSwapPool('HBAR');
    if (hbarPool) {
      console.log('✅ HBAR Pool on SaucerSwap:');
      console.log(`   Pool ID: ${hbarPool.poolId}`);
      console.log(`   Pair: ${hbarPool.token0}/${hbarPool.token1}`);
      console.log(`   TVL: $${hbarPool.liquidityUSD.toLocaleString()}`);
      console.log(`   24h Volume: $${hbarPool.volumeUSD.toLocaleString()}`);
      console.log(`   ${hbarPool.token0} Price: $${hbarPool.token0Price.toFixed(6)}`);
      console.log(`   ${hbarPool.token1} Price: $${hbarPool.token1Price.toFixed(6)}`);
      console.log(`   DEX: ${hbarPool.dex}`);
      console.log(`   Network: ${hbarPool.network}`);
    } else {
      console.log('⚠️  No HBAR pool found on SaucerSwap');
    }
  } catch (error) {
    console.log('❌ SaucerSwap pool query failed:', error instanceof Error ? error.message : error);
  }
  console.log();

  // Test 6: Cross-DEX Liquidity Comparison
  console.log('📊 Test 6: Cross-DEX Liquidity Comparison (HBAR)');
  console.log('-'.repeat(80));
  try {
    const liquidityComparison = await compareCrossChainLiquidity('HBAR');
    
    if (liquidityComparison.hedera) {
      console.log('✅ Hedera (SaucerSwap):');
      console.log(`   TVL: $${liquidityComparison.hedera.liquidityUSD.toLocaleString()}`);
      console.log(`   Volume: $${liquidityComparison.hedera.volumeUSD.toLocaleString()}`);
      console.log(`   Pair: ${liquidityComparison.hedera.token0}/${liquidityComparison.hedera.token1}`);
    } else {
      console.log('⚠️  Hedera: Not available');
    }
    
    if (liquidityComparison.ethereum) {
      console.log('\n✅ Ethereum (Uniswap):');
      console.log(`   TVL: $${liquidityComparison.ethereum.liquidityUSD.toLocaleString()}`);
      console.log(`   Volume: $${liquidityComparison.ethereum.volumeUSD.toLocaleString()}`);
      console.log(`   Pair: ${liquidityComparison.ethereum.token0}/${liquidityComparison.ethereum.token1}`);
    } else {
      console.log('\n⚠️  Ethereum: Not available');
    }
    
    console.log('\n🎯 Recommendation:');
    console.log(`   Preferred DEX: ${liquidityComparison.recommendation.preferredDex.toUpperCase()}`);
    console.log(`   Reason: ${liquidityComparison.recommendation.reason}`);
    if (liquidityComparison.recommendation.liquidityAdvantage) {
      console.log(`   Liquidity Advantage: ${liquidityComparison.recommendation.liquidityAdvantage}`);
    }
    if (liquidityComparison.recommendation.riskComparison) {
      console.log(`   Risk: ${liquidityComparison.recommendation.riskComparison}`);
    }
  } catch (error) {
    console.log('❌ Cross-DEX comparison failed:', error instanceof Error ? error.message : error);
  }
  console.log();

  console.log('='.repeat(80));
  console.log('✅ HEDERA-FIRST INTEGRATION TEST COMPLETE');
  console.log('='.repeat(80));
}

// Run the test
testHederaIntegration().catch(console.error);
