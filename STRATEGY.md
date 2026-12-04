# BTC Ledger Trading Strategy (v2 — Fair-Ranked Multi-Scale Breakout & Climax Shield)

## Objective & Core Evolution from v1
The competition scores entries on $\text{Score} = \lfloor F \times (1 - D) \rfloor$ in pBTC over an unseen 72-hour (288 × 15-minute) window of `ETH`, `SOL`, and `RAY` quoted against `BTC`, with a `0.3%` fee per side (`~0.6%` round-trip) and at least 1 filled trade.

Out-of-sample stress testing across a 72-scenario / 16-regime Mock Judge Arena (covering bull, bear, sideways chop, pump-and-dump, dump-and-pump, single-asset rotation, high-vol shocks, co-integrated DEX spreads, compression-to-breakout, late crashes, fakeouts, and multi-wave regimes) identified four structural weaknesses in `v1`:
1. **Line-order `RAY`-first bias**: Because `updateBasket()` ran on `RAY`'s line, high-volatility `RAY` received first allocation on Basket breakouts before calmer `ETH`/`SOL`.
2. **Co-integrated overextension chasing**: Buying an asset already `> +0.8%` ahead of the 3-asset basket caused immediate mean-reversion losses on co-integrated DEX pools.
3. **Compression-to-breakout latency**: Waiting solely for `40–48` bar linear regression missed the early half of sudden crypto breakouts following quiet consolidations.
4. **Slow reversal & climax giveback**: Waiting for individual trailing stops during broad market reversals or single-asset climax spikes inflated worst drawdown $D$.

## v2 Architecture

1. **Exact Integer Ledger Mirror (`BigInt`)**
   - Tracks `btc`, per-asset quantities, pending next-open fills (`t === pending.t + 15m`), total equity $E$, and running peak equity $\text{peak}_E$ using exact integer math. Zero rejected orders across all 72 scenarios.

2. **Fast Institutional Basket Breakout + Fair Cross-Asset Ranking**
   - Detects broad compression breakouts when the 3-asset equal-weight Alt-Basket breaks above its rolling 44-bar high (`+0.2%`) with a clean 18-bar linear surge (`R² >= 0.70`, `Z >= 2.0`, `ret >= +1.2%`), non-negative breadth across all 3 assets, and calm realized volatility (`bsig <= 0.52%`).
   - Eliminates `RAY`-first bias by ranking eligible assets on risk-adjusted momentum penalized by relative overextension: `(ret_18 / sigma) - 3 * max(0, rel_12)`, capping simultaneous holdings at the Top-2 assets (Markowitz variance reduction).
   - **Smart Capital Utilization**: Allocates `~56%` per asset when 2 assets qualify, or up to `98%` when only 1 clean asset qualifies so capital is not left idle during a confirmed breakout.

3. **Anti-Overextension Gate & Multi-Scale Structural Channels**
   - Retains the proven `48 / 72 / 96` bar structural channels (`R² >= 0.56–0.60`, `Z >= 2.0`) and `40`-bar slow basket channel, now guarded by an **Anti-Overextension Gate** (`rel_24 <= +0.8%`) and a non-negative 48-bar Basket guard (overridden only on ultra-clean solo trends `R² >= 0.72`).

4. **Layered Drawdown Protection & Climax Profit-Lock**
   - **Failed-Breakout Fast Scratch**: Exits a fast-breakout entry immediately if the Basket drops `>= 0.9%` below its breakout trigger within `14` bars while unrealized PnL is `< +0.2%`, cutting fakeout losses early.
   - **Basket Reversal Shield**: Exits open positions when the 3-asset Basket drops `>= 2.8%` from its post-entry high-water mark with a `<= -1.7%` 16-bar slide.
   - **Climax Profit-Lock**: Harvests gains into strength when an individual position reaches `>= +4.5%` unrealized profit while overextended `>= +1.8%` ahead of the 12-bar Basket, locking in `F` with minimal drawdown giveback.
   - **Volatility-Adaptive Stops & Portfolio Drawdown Governor**: Hard stop `[2.2%, 3.4%]`, tiered profit-lock trailing stops (`3.0% -> 2.2% -> 1.6%`), portfolio DD governor (`1.5%` half-size warning, `2.6%` new-entry halt), and step-`286` Compliance Guard (`20%` minimal trade if `filledTrades === 0`).

## Determinism
Pure erasable TypeScript with zero external dependencies, zero randomness, and zero wall-clock checks.
