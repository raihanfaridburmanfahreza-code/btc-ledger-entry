# BTC Ledger Entry — Multi-Scale Structural Trend & Drawdown Governor

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/raihanfaridburmanfahreza-code/btc-ledger-entry/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/raihanfaridburmanfahreza-code/btc-ledger-entry/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

Autonomous, deterministic TypeScript trading bot built for make.fun's [BTC Ledger: Trade 14 Assets, Keep the Most BTC](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) bounty (`agent-fun/btc-ledger/v1`).

## Overview
- **Goal**: Maximize $\lfloor F \times (1 - D) \rfloor$ in pBTC over 288 fifteen-minute candles (`ETH`, `SOL`, `RAY` vs `BTC`) with a `0.3%` per-side fee and at least 1 filled trade.
- **Approach**: Exact `BigInt` ledger mirroring, multi-scale linear-regression $R^2$ & Z-score trend detection (`48/72/96` bars), cross-asset Alt-Basket regime confirmation (`40` bars), inverse-volatility sizing with winner pyramiding, volatility-adaptive profit-lock trailing stops, portfolio drawdown governor, and end-of-window compliance guard.
- See [STRATEGY.md](./STRATEGY.md) for the full design.

## Run
```bash
node main.ts
```
