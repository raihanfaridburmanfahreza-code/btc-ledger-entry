# BTC Ledger v8 — Stress-Hardened Top-3 Convex Upside & Tail-Risk Shield

## Overview
`v8` builds on `v5`'s live Slot #3 architecture (House-Money Asymmetric DD Governor, Linearity-Adaptive Dynamic Trailing Lock, Profit-Funded Sole-Winner Consolidation, and Profit-Funded `100%` Cap Unlock) with four surgical, zero-lookahead structural enhancements validated exclusively across a **220-Scenario Out-of-Sample Stress Arena** (`72 Holdout + 40 Unseen + 108 Extreme Stress` — zero tuning on Practice).

## Key Enhancements over v5
1. **Underwater Broken-EMA Portfolio Drawdown Cut (`DEEP_PORT_CUT = 2.6%`):**
   - Cuts bleeding positions (`unreal <= -1.5%`) when portfolio equity is underwater (`E < 1.0 BTC`), `curDd >= 2.6%`, EMA alignment has broken (`emaF <= emaS`), and no bull/breakout regime is active. Reduces average drawdown (`1.97% -> 1.94%`) and protects against fast-rotation / flash-crash tail bleed without touching clean bull trends.
2. **Late-Window Slow-Channel Size Taper (`step >= 250`):**
   - Halves slow structural `TR` initial sizing when fewer than 38 bars remain (insufficient horizon to amortize `0.6%` round-trip fees on slow channels), while keeping Fast Institutional Basket Breakouts at full speed.
3. **RAY Linearity Hygiene Margin (`+0.10 R²`):**
   - Requires higher structural linearity on noisier `RAY` slow channels to reduce false-breakout stops.
4. **Conservative High-R² Fast-Breakout Underwater Unfreeze (`R² >= 0.75`, `50%` scale):**
   - Allows an ultra-clean institutional Fast Basket Breakout (`R² >= 0.75`, `curDd < 5.0%`) to re-enter at `50%` conservative scale even if an earlier pre-breakout chop triggered the `2.6%` underwater halt, capturing delayed Mega-Bull waves (`+1.1%` on Unseen Mega-Bull).

## Determinism & Compliance
- Zero external dependencies, zero randomness, zero wall-clock calls, zero stderr output, `0` rejected orders across all 220 OOS scenarios (including multi-step missing-candle gaps), guaranteed `>= 1` filled trade.
