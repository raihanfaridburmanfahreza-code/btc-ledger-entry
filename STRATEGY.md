# BTC Ledger v5 — Top-3 Convex Upside & Profit-Funded Pyramiding Strategy

## Overview
`v5` targets **Top-3 Final payout convexity** under the scoring objective `Final_BTC * (1 - worst_DD)`. It keeps `v2`'s ultra-defensive posture (`DD_HALT = 2.6%`, `98%/99%` caps, tight stops) whenever initial principal is at risk, and selectively unlocks asymmetric upside **only when funded by realized/unrealized profit** during structurally clean trends.

## Key Mechanisms
1. **Zero-Regression House-Money DD Governor & Conviction Boost (from `v4`):**
   - Strictly enforces `DD_HALT_UNDERWATER = 2.6%` while `E < 1.004 BTC`; unlocks Wave-2 continuation up to `4.8%` drawdown only when `E >= 1.004 BTC`.
   - Applies a `1.25x` structural conviction boost when `E >= 1.015 BTC` and `curDd < 1.5%`.
2. **Linearity-Adaptive Dynamic Profit Trailing Lock:**
   - On noisy rallies (`48`-bar `R² < 0.70`), retains tight profit locks (`+6.8% -> 2.2%` trail, `+10.5% -> 1.6%` trail) to harvest spikes before snapback.
   - On structurally clean bull trends (`48`-bar `R² >= 0.70`), dynamically widens profit locks (`+8.5% -> 2.8%` trail, `+13.5% -> 2.2%` trail) so Top-3 mega-bull waves (`+12%..+28%`) are not choked out by normal 1.7% mid-trend pullbacks.
3. **Profit-Funded Sole-Winner Consolidation (`max_adds = 2`):**
   - When a sole surviving position (`otherHeld === 0`) is already in solid unrealized profit (`>= +1.5%`) with clean trend structure (`R²_48 >= 0.60`, `rel24 <= 1.8%`, `curDd < 1.5%`), consolidates idle BTC into the proven winning leader instead of leaving capital unused.
4. **Profit-Funded `100%` Exposure Cap Unlock:**
   - Retains conservative `98% / 99%` caps when principal is at risk; unlocks `100% / 100%` exposure (and `100%` solo breakout allocation) strictly when funded by profit (`unreal >= +1.2%` on pyramid/consolidation or `E >= 1.015 BTC` with `curDd < 1.5%`).
5. **Determinism & Compliance:**
   - Zero external dependencies, zero randomness, zero wall-clock calls, zero stderr output, guaranteed `>= 1` filled trade.
