# BTC Ledger Trading Strategy (v1)

## Objective & Market Physics
The competition scores entries on $\text{Score} = \lfloor F \times (1 - D) \rfloor$ in pBTC over an unseen 72-hour (288 × 15-minute) window of `ETH`, `SOL`, and `RAY` quoted against `BTC`, with a `0.3%` fee per side (`~0.6%` round-trip) and a minimum bar of at least 1 filled trade. Because `BTC` itself is the base currency, staying in `BTC` is a zero-drawdown defensive stance during altcoin downtrends or sideways chop.

Key structural constraints modeled directly in `main.ts`:
- **High round-trip friction (`~60 bps`)**: High-frequency 15-minute signals bleed to fees. Only sustained multi-hour directional trends can overcome fees with positive expectancy.
- **Widened `high`/`low` ratio bounds**: Because candle highs/lows are cross-ratio extrema (`asset_high / btc_low`), all trend, volatility, and trailing-stop calculations rely exclusively on `close` prices (and `open` for exact fill tracking).
- **Asymmetric drawdown penalty**: Drawdown $D$ multiplies final BTC $F$ directly, so avoiding false breakouts in bear/chop regimes and capping consecutive stop-outs is as important as capturing bull trends.

## Decision Architecture

1. **Exact Integer Ledger Mirror (`BigInt`)**
   - Tracks `btc`, per-asset quantities, pending next-open fills (verified against `t === pending.t + 15m` to handle any missing-candle gaps), total equity $E$, and running peak equity $\text{peak}_E$ using the exact integer arithmetic of `btc-ledger/v1`.
   - Accounts for unsettled pending buys from prior steps when computing available BTC, eliminating `insufficient_btc` order rejections.

2. **Multi-Scale Structural Trend & Alt-Basket Regime Detection**
   - **Three individual structural channels** over 12h (`48` bars), 18h (`72` bars), and 24h (`96` bars): each requires minimum log-return above fee hurdles, volatility-normalized trend Z-score $\ge 2.0$, and linear-regression linearity $R^2 \ge 0.56\text{–}0.60$.
   - **Cross-asset Alt-Basket channel** (`40` bars): averages normalized log-prices across `ETH`, `SOL`, and `RAY` to cancel idiosyncratic noise and detect broad altcoin-vs-BTC uptrends early (`R² >= 0.66`, `Z >= 2.2`, `ret >= 1.5%`).
   - **Entry hygiene filters**: requires fast EMA (`14`) > slow EMA (`42`), positive 4-hour confirmation return (`16` bars), realized 15m volatility below `0.58%` (blocking flash-crash regimes), and rejects extreme single-bar spikes (`> 1.6%`) to avoid negative lag-1 microstructure mean reversion.

3. **Volatility-Scaled Sizing, Pyramiding & Drawdown Governor**
   - Initial entries are inverse-volatility scaled around `55%` (target 15m $\sigma = 0.34\%$), allocating more to calmer assets (`ETH`) and less to volatile assets (`RAY`).
   - **Pyramiding**: Adds a second tranche (`~40%`, vol-scaled, up to `95%` per asset / `98%` total) only after an existing position is confirmed in profit (`>= +1.2%`) and portfolio drawdown is clean (`< 1.5%`).
   - **Portfolio Drawdown Governor**: Halves new entry size when portfolio drawdown exceeds `1.5%` and halts new speculative entries at `2.5%` drawdown to protect `F * (1 - D)`.

4. **Volatility-Adaptive Exits, Profit-Lock & Compliance Guard**
   - Exits (`sell 100%`) on volatility-scaled close-to-close trailing stop (`9.5 * sigma`, clamped `[3.0%, 5.5%]`), tightening to `2.4%` after `+6.5%` peak profit and `1.8%` after `+10.5%` peak profit; or on a volatility-scaled hard stop (`[2.2%, 3.5%]`); or on a decisive EMA trend break with negative 3-hour return.
   - Imposes post-exit cooldowns (`16` bars after loss, `10` bars after profit) to prevent whipsaw re-entries.
   - **End-of-Window Compliance Guard**: No new speculative entries after step `262`. If `filledTrades === 0` at step `286` (e.g., in a 72-hour bear market where staying in BTC was optimal), executes a single minimal `20%` buy (preferring `ETH`) to guarantee compliance with the `>= 1` filled trade rule.

## Determinism
Pure erasable TypeScript with zero external dependencies, zero randomness, and zero wall-clock checks. Reproduces identical action logs byte-for-byte across repeated executions.
