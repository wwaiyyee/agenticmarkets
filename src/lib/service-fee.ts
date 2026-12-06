/**
 * AURA pricing: a published price list, shown before the owner starts an analysis.
 * AURA sells the investigation, not the swap: a deep investigation has a flat price and a swap
 * carries no extra AURA fee. Nothing is collected on testnet: no payment is requested, signed or
 * verified, and the economics gate stays NOT_APPLICABLE until a real collection path exists
 * (WEB-07, after P0 and a team scope decision).
 */
export const ANALYSIS_PRICE_USD = "1.00";
export const SERVICE_FEE_COLLECTED = false;
export const analysisPriceLabel = `$${ANALYSIS_PRICE_USD}`;
export const PRICING_NOTE = SERVICE_FEE_COLLECTED ? "" : "not collected on testnet";
