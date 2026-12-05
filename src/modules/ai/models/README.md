# AI Models Architecture

## Current Implementation (Phase 1 - Quick MVP)

**Reality Check:** We're using GPT-4 with structured prompts, NOT pre-trained ML models.

### Why Not Pre-trained Models Yet?

1. **Time Constraint:** Training ML models requires:
   - Collecting 1000+ labeled historical trades
   - Feature engineering (100+ technical indicators)
   - Training (Random Forest, XGBoost, Neural Networks)
   - Backtesting on out-of-sample data
   - Hyperparameter tuning
   - **Timeline: 2-4 weeks minimum**

2. **Data Requirements:**
   - Historical price data (1+ years)
   - DEX liquidity snapshots
   - Contract deployment/exploit history
   - Labeled outcomes (success/fail trades)

3. **Infrastructure:**
   - Model training pipeline
   - Model versioning (MLflow, Weights & Biases)
   - Inference serving
   - Retraining automation

## Current Approach (Practical for 2-day deadline)

### Hybrid Architecture:
```
Real Data → Proven Indicators → GPT-4 Reasoning → Structured Decision
```

**Advantages:**
- ✅ Works immediately (no training needed)
- ✅ Uses proven technical indicators (RSI, MACD - 50+ years backtested)
- ✅ Explainable (GPT-4 provides reasoning)
- ✅ Flexible (easy to adjust logic)

**Limitations:**
- ❌ Not "learned" from data
- ❌ No continuous improvement
- ❌ Relies on GPT-4 API cost

## Future Implementation (Phase 2 - Production ML)

### Proposed Architecture:

#### **1. Market Prediction Model**
- **Type:** XGBoost Classifier
- **Input Features (50+):**
  - Technical indicators (RSI, MACD, Bollinger, etc.)
  - Price momentum (5min, 15min, 1h, 4h, 1d)
  - Volume patterns
  - Volatility metrics
- **Target:** BUY/SELL/HOLD classification
- **Training Data:** Historical trades with labels

#### **2. Security Risk Model**
- **Type:** Random Forest Classifier
- **Input Features:**
  - Contract verification status
  - Compiler version patterns
  - Function signature analysis
  - Token holder distribution
  - Historical exploit patterns
- **Target:** HIGH_RISK/MEDIUM_RISK/LOW_RISK
- **Training Data:** Known scam/legitimate contracts

#### **3. Liquidity Prediction Model**
- **Type:** Gradient Boosting Regressor
- **Input Features:**
  - Current pool depth
  - 24h volume
  - Token age
  - Number of liquidity providers
  - Historical slippage
- **Target:** Predicted slippage for given trade size
- **Training Data:** Historical DEX transactions

#### **4. Decision Ensemble Model**
- **Type:** Stacking Classifier (Meta-model)
- **Input:** Predictions from 3 models above + confidence scores
- **Target:** Final APPROVE/REJECT/INVESTIGATE
- **Training Data:** Historical investigation outcomes

## Practical Path Forward

### Option 1: Keep Current (Recommended for Demo)
- Use GPT-4 + proven indicators
- Add Brier scoring for performance tracking
- Collect data for future ML training

### Option 2: Pre-trained Models from HuggingFace (Compromise)
- Use existing fintech/trading models
- Fine-tune on DeFi data (still needs weeks)
- Example: `yiyanghkust/finbert-tone` for sentiment

### Option 3: Build Custom ML (Long-term)
- Collect 6 months of AURA investigation data
- Train custom models
- Continuous retraining pipeline
- **Timeline: Q2 2024+**

## User's Actual Request

Based on "use the pretrained models, not only using the llm with different prompts":

**Two interpretations:**

**A) Pre-trained ML models (Random Forest, XGBoost, etc.):**
   - Requires training data + 2-4 weeks
   - Not feasible for 2-day deadline

**B) Pre-trained language models (BERT, FinBERT, etc.):**
   - Can load from HuggingFace
   - Still need fine-tuning for DeFi
   - Faster but limited accuracy without training

**Which one did you mean?**
