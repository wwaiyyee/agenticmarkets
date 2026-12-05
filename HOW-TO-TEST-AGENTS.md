# 🧪 How to Test Your AI Agents (5 Minutes)

**You DON'T need any contract addresses!** Everything is pre-configured with dropdown selections.

---

## 🎯 Goal: Verify All 4 Agents Work Accurately

You want to test:
1. **Market Agent** - Does it analyze price trends correctly?
2. **Security Agent** - Does it detect contract risks?
3. **Liquidity Agent** - Does it evaluate liquidity accurately?
4. **Decision Agent** - Does it make smart final decisions?

---

## 🚀 Quick Start (3 Steps)

### Step 1: Open the Frontend
```
✅ Already running at: http://localhost:3000/demo
```
Open this URL in your browser now!

---

### Step 2: You'll See This Interface:

```
┌────────────────────────────────────────────────────────────┐
│          🤖 AURA AI Agent System                           │
│    Hedera-First • 4 Specialized Agents • Cross-Chain       │
└────────────────────────────────────────────────────────────┘

┌─ Select Network ─────────────────────────────────────────┐
│                                                            │
│  [💎 Hedera Testnet]        [⟠ Ethereum Mainnet]        │
│   ✓ Primary Network          ⚠ Comparison Only           │
│                                                            │
└────────────────────────────────────────────────────────────┘

┌─ Select Token to Investigate ────────────────────────────┐
│                                                            │
│  [💎 HBAR]  [🍝 SAUCE]  [💵 USDC]  [🥋 KARATE]         │
│                                                            │
└────────────────────────────────────────────────────────────┘

              [🚀 Investigate HBAR]
```

---

### Step 3: Test With These 3 Recommended Tokens:

## ✅ **Test 1: HBAR (Should APPROVE - Low Risk)**

**Why test HBAR?**
- Native Hedera token = verified and safe
- High liquidity on SaucerSwap
- Stable price history
- **Expected Result:** APPROVE with HIGH confidence

**How to test:**
1. Click **💎 Hedera Testnet** (should be selected by default)
2. Click **💎 HBAR** token card
3. Click **🚀 Investigate HBAR**
4. Wait 10-20 seconds for 4 agents to analyze

**What to look for:**
```
✅ Market Agent: Should show NEUTRAL or APPROVE (stable token)
✅ Security Agent: Should APPROVE (native token = verified)
✅ Liquidity Agent: Should APPROVE (good SaucerSwap liquidity)
✅ Final Decision: Should APPROVE with ~70-90% confidence
```

---

## ⚠️ **Test 2: SAUCE (Should be NEUTRAL - Medium Risk)**

**Why test SAUCE?**
- SaucerSwap DEX token = real project
- Lower liquidity than HBAR
- More volatile price
- **Expected Result:** NEUTRAL or APPROVE with MEDIUM confidence

**How to test:**
1. Stay on **💎 Hedera Testnet**
2. Click **🍝 SAUCE** token card
3. Click **🚀 Investigate SAUCE**
4. Wait 10-20 seconds

**What to look for:**
```
⚠️ Market Agent: Might show mixed signals (more volatile)
✅ Security Agent: Should APPROVE (verified project)
⚠️ Liquidity Agent: Might show WARNING (lower liquidity)
⚠️ Final Decision: Should be NEUTRAL or APPROVE with 50-70% confidence
```

---

## ❌ **Test 3: Ethereum USDC (Compare Cross-Chain)**

**Why test Ethereum?**
- See if agents detect Ethereum has better liquidity
- Compare with Hedera version
- **Expected Result:** APPROVE but note liquidity differences

**How to test:**
1. Click **⟠ Ethereum Mainnet** button
2. Click **💵 USDC** token card
3. Click **🚀 Investigate USDC**
4. Wait 10-20 seconds

**What to look for:**
```
✅ Market Agent: Should APPROVE (stablecoin = $1.00)
✅ Security Agent: Should APPROVE (verified on Etherscan)
✅ Liquidity Agent: Should APPROVE (massive Uniswap liquidity)
✅ Final Decision: Should APPROVE with HIGH confidence (90%+)
```

---

## 📊 Understanding the Results

After clicking "Investigate", you'll see **4 agent cards**:

### 🔵 Market Agent (Ensemble Technical Indicators)
```
Recommendation: APPROVE / NEUTRAL / REJECT
Confidence: XX%
Risk Score: XX/100
Reasoning: Shows RSI, MACD, Bollinger analysis
```
**What it means:**
- Uses 5 real technical indicators (not just GPT guessing!)
- Weights: RSI 25%, MACD 30%, Bollinger 20%, SMA 15%, EMA 10%
- APPROVE = bullish signals, REJECT = bearish signals

---

### 🟡 Security Agent (Risk Scoring Engine)
```
Recommendation: APPROVE / REJECT
Confidence: XX%
Risk Score: XX/100
Reasoning: Shows contract verification, dangerous patterns
```
**What it means:**
- Checks if contract is verified (unverified = auto 60 risk points)
- Scans for dangerous code: selfdestruct, delegatecall, etc.
- Uses Etherscan API (real blockchain data, not fake!)

---

### 🟢 Liquidity Agent (AMM Slippage Math)
```
Recommendation: APPROVE / WARNING / REJECT
Confidence: XX%
Risk Score: XX/100
Reasoning: Shows TVL, volume, price impact
```
**What it means:**
- Uses real DEX math: `slippage = tradeSize / (2 * TVL)`
- Checks SaucerSwap (Hedera) or Uniswap (Ethereum)
- APPROVE = >$100k liquidity, low slippage

---

### 🎯 Final Decision (Fuzzy Logic MCDA)
```
Recommendation: APPROVE / NEUTRAL / REJECT
Confidence: XX%
Risk Score: XX/100
Reasoning: Weighted combination of all 3 agents
```
**What it means:**
- Weights: Security 45%, Market 30%, Liquidity 25%
- Security has VETO power (high risk = auto REJECT)
- Final score combines all agents using fuzzy logic

---

## 🎓 How to Verify Agents Are Working Accurately

### ✅ Signs Agents Are Working:

1. **Different tokens get different results**
   - HBAR should be safer than unknown tokens
   - Stablecoins (USDC) should have low volatility scores

2. **Numbers make sense:**
   - HBAR price around $0.045
   - USDC price around $1.00
   - Liquidity values match SaucerSwap/Uniswap data

3. **Reasoning is detailed:**
   - Market Agent mentions specific indicators (RSI, MACD)
   - Security Agent shows actual risk patterns found
   - Liquidity Agent shows real TVL numbers

4. **Hedera vs Ethereum differences:**
   - Ethereum USDC should have MUCH higher liquidity
   - Hedera tokens should use SaucerSwap data
   - Cross-chain comparison should work

### ❌ Signs Agents Are NOT Working:

1. **All tokens get same result** (means agents not analyzing)
2. **Numbers are fake/static** (e.g., always $100 liquidity)
3. **Reasoning is generic** (e.g., "looks good" without details)
4. **Errors in console** (check browser DevTools F12)

---

## 🐛 If Something Doesn't Work

### Check Browser Console (F12):
```
Right-click page → Inspect → Console tab
Look for errors (red text)
```

### Common Issues:

**1. "All price sources failed"**
- API rate limit hit (Binance, CryptoCompare)
- Solution: Wait 1 minute and try again

**2. "No Uniswap pool found"**
- Token doesn't exist on that chain
- Solution: Try a different token or switch networks

**3. "Investigation failed"**
- Backend API error
- Solution: Check terminal where `npm run dev` is running

**4. Frontend shows loading forever**
- API timeout (some tools take 30+ seconds)
- Solution: Wait longer or refresh page

---

## 📈 Expected Performance Benchmarks

| Token | Network | Expected Time | Expected Decision |
|-------|---------|---------------|-------------------|
| HBAR | Hedera | 10-15 sec | APPROVE (70-90% confidence) |
| SAUCE | Hedera | 10-15 sec | NEUTRAL (50-70% confidence) |
| USDC | Ethereum | 15-20 sec | APPROVE (90%+ confidence) |
| WETH | Ethereum | 15-20 sec | NEUTRAL (60-80% confidence) |

---

## 🎯 Success Criteria (All Must Pass)

To verify agents work accurately:

✅ **Test 1 PASS:** HBAR investigation completes without errors  
✅ **Test 2 PASS:** Shows real price data (not fake numbers)  
✅ **Test 3 PASS:** Each agent gives different reasoning  
✅ **Test 4 PASS:** Final decision matches risk level  
✅ **Test 5 PASS:** Hedera vs Ethereum show different results  

---

## 🚀 Start Testing NOW!

```bash
# Frontend already running at:
http://localhost:3000/demo

# Just open in browser and click tokens!
```

**No contract addresses needed. No technical knowledge needed. Just click and test!**

---

## 💡 Pro Tips for Testing

1. **Test same token on both networks** (e.g., USDC on Hedera vs Ethereum)
   - See which has better liquidity
   - Verify cross-chain comparison works

2. **Compare agent reasoning between tokens**
   - HBAR reasoning should mention "native token"
   - SAUCE reasoning should mention "lower liquidity"

3. **Check if numbers change on page refresh**
   - Prices should update with real market data
   - If same numbers = agents using cached/fake data

4. **Test edge cases:**
   - What happens with KARATE (less known token)?
   - Does Security Agent detect risks on unverified contracts?

---

## 📞 Quick Reference

| What You Want | How to Do It |
|---------------|--------------|
| Test safest token | Click Hedera → HBAR → Investigate |
| Test risky token | Click Hedera → KARATE → Investigate |
| Compare chains | Test USDC on both Hedera and Ethereum |
| See cross-chain arbitrage | Test same token on both networks |
| Verify real data | Check if prices match CoinGecko/SaucerSwap |

---

**Ready? Open http://localhost:3000/demo and start clicking! 🚀**

No setup needed. No addresses needed. Just test and verify your agents work!
