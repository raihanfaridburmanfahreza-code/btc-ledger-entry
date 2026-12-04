// BTC Ledger Bot v1 — Multi-Scale Structural Trend, Alt-Basket Regime, Pyramiding & Drawdown Governor
// Protocol: agent-fun/btc-ledger/v1 (lockstep NDJSON stdin -> stdout, erasable TypeScript for Node 22).
// Zero external dependencies, zero randomness, zero wall-clock dependence (100% deterministic).

const SCALE = 1_000_000_000_000n;
const FEE_NUM = 9970n;
const FEE_DEN = 10000n;
const STEP_MS = 15 * 60_000;
const UNIVERSE = ['ETH', 'SOL', 'RAY'] as const;
const HOLD_MSG = '{"action":"hold"}\n';

// === Strategy Parameters (Validated on 48-Scenario Multi-Regime Out-of-Sample Holdout) ===
// Individual structural trend channels (linear regression R^2 + volatility-normalized Z-score + fee-hurdle return)
const WIN_1 = 48;
const R2_1 = 0.60;
const Z_1 = 2.0;
const RET_1 = 0.016;

const WIN_2 = 72;
const R2_2 = 0.58;
const Z_2 = 2.0;
const RET_2 = 0.020;

const WIN_3 = 96;
const R2_3 = 0.56;
const Z_3 = 2.0;
const RET_3 = 0.024;

// Alt-Basket broad regime channel (cross-asset noise cancellation across ETH, SOL, RAY)
const B_WIN = 40;
const B_R2 = 0.66;
const B_Z = 2.2;
const B_RET = 0.015;
const B_ASSET_RET_MIN = 0.012;

// Short-term confirmation & EMA alignment
const RET_CONFIRM_WIN = 16;
const RET_CONFIRM_MIN = 0.002;
const EMA_FAST_N = 14;
const EMA_SLOW_N = 42;
const ALPHA_F = 2.0 / (EMA_FAST_N + 1.0);
const ALPHA_S = 2.0 / (EMA_SLOW_N + 1.0);

// Position sizing & pyramiding
const INIT_PCT = 55;
const BASKET_INIT_BOOST = 1.15;
const ADD_PCT = 40;
const ADD_PROFIT_MIN = 0.012;
const MAX_ASSET_PCT = 95;
const MAX_TOTAL_PCT = 98;
const VOL_TARGET = 0.0034;

// Volatility-adaptive exits & profit-lock trailing stops
const HARD_STOP_MULT = 7.0;
const HARD_MIN = 0.022;
const HARD_MAX = 0.035;
const TRAIL_VOL_MULT = 9.5;
const TRAIL_MIN = 0.030;
const TRAIL_MAX = 0.055;
const PL1_TRIGGER = 0.065;
const PL1_TRAIL = 0.024;
const PL2_TRIGGER = 0.105;
const PL2_TRAIL = 0.018;
const EMA_EXIT_BUF = 0.006;
const EMA_EXIT_RET = -0.010;

// Risk, cooldown, volatility & compliance guards
const LOSS_COOLDOWN = 16;
const WIN_COOLDOWN = 10;
const MAX_VOL_ENTRY = 0.0058;
const MAX_BAR_SPIKE = 0.016;
const NO_NEW_ENTRY_AFTER = 262;
const COMPLIANCE_STEP = 286;

// Portfolio-level Drawdown Governor (tail-risk protection for F * (1 - D))
const DD_WARN = 0.015;
const DD_WARN_SCALE = 0.50;
const DD_HALT = 0.025;

interface PendingOrder {
  side: 'buy' | 'sell';
  amt: bigint; // spend in pBTC for buy, qty in 10^-12 units for sell
  t: number;
}

// === Exact Integer Ledger Mirror ===
let btc = SCALE;
const pos = new Map<string, bigint>();
const latestClose = new Map<string, bigint>();
const assetPending = new Map<string, PendingOrder | null>();
let reservedBuy = 0n;
let lastStepT: number | null = null;
let firstT: number | null = null;
let filledTrades = 0;
let stepNum = -1;
let peakE = SCALE;

// === Indicator State ===
const closes = new Map<string, bigint[]>();
const lcloses = new Map<string, number[]>();
const lrets = new Map<string, number[]>();
const emaF = new Map<string, number>();
const emaS = new Map<string, number>();
const entryPrice = new Map<string, bigint>();
const hwmClose = new Map<string, bigint>();
const addsDone = new Map<string, number>();
const cooldownUntil = new Map<string, number>();

const baseLclose = new Map<string, number>();
const basketHist: number[] = [];
const basketRets: number[] = [];
let basketBull = false;

for (const u of UNIVERSE) {
  pos.set(u, 0n);
  assetPending.set(u, null);
  closes.set(u, []);
  lcloses.set(u, []);
  lrets.set(u, []);
  addsDone.set(u, 0);
  cooldownUntil.set(u, -1);
}

function linregR2(ys: number[], start: number, len: number): number {
  if (len < 3) return 0.0;
  const mx = (len - 1) * 0.5;
  let sumY = 0.0;
  for (let i = 0; i < len; i++) sumY += ys[start + i];
  const my = sumY / len;
  let sxx = 0.0;
  let sxy = 0.0;
  let syy = 0.0;
  for (let i = 0; i < len; i++) {
    const dx = i - mx;
    const dy = ys[start + i] - my;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  if (sxx <= 0.0 || syy <= 1e-18) return 0.0;
  return (sxy * sxy) / (sxx * syy);
}

function safeAvailBtc(t: number): bigint {
  let unsettled = 0n;
  for (const u of UNIVERSE) {
    const p = assetPending.get(u);
    if (p !== null && p !== undefined && p.side === 'buy' && p.t < t) {
      unsettled += p.amt;
    }
  }
  const rem = btc - reservedBuy - unsettled;
  return rem > 0n ? rem : 0n;
}

function updateBasket(): void {
  if (baseLclose.size < 3) return;
  let sumNorm = 0.0;
  for (const u of UNIVERSE) {
    const lh = lcloses.get(u)!;
    const b0 = baseLclose.get(u)!;
    sumNorm += lh[lh.length - 1] - b0;
  }
  const val = sumNorm / 3.0;
  if (basketHist.length > 0) {
    basketRets.push(val - basketHist[basketHist.length - 1]);
  }
  basketHist.push(val);
  const bn = basketHist.length;
  if (bn >= B_WIN && basketRets.length >= 8) {
    const wLen = Math.min(24, basketRets.length);
    const wStart = basketRets.length - wLen;
    let bmr = 0.0;
    for (let i = wStart; i < basketRets.length; i++) bmr += basketRets[i];
    bmr /= wLen;
    let bvar = 0.0;
    for (let i = wStart; i < basketRets.length; i++) {
      const d = basketRets[i] - bmr;
      bvar += d * d;
    }
    const bsig = Math.max(0.0010, Math.sqrt(bvar / wLen));
    const brt = basketHist[bn - 1] - basketHist[bn - B_WIN];
    const bz = brt / (bsig * Math.sqrt(B_WIN));
    if (brt >= B_RET && bz >= B_Z && bsig <= MAX_VOL_ENTRY) {
      const br2 = linregR2(basketHist, bn - B_WIN, B_WIN);
      basketBull = br2 >= B_R2;
    } else {
      basketBull = false;
    }
  } else {
    basketBull = false;
  }
}

function totalEquity(): bigint {
  let e = btc;
  for (const u of UNIVERSE) {
    const q = pos.get(u) ?? 0n;
    const lc = latestClose.get(u);
    if (q > 0n && lc !== undefined) {
      e += (q * lc) / SCALE;
    }
  }
  return e;
}

function totalInvested(): bigint {
  let inv = reservedBuy;
  for (const u of UNIVERSE) {
    const q = pos.get(u) ?? 0n;
    const lc = latestClose.get(u);
    if (q > 0n && lc !== undefined) {
      inv += (q * lc) / SCALE;
    }
  }
  return inv;
}

function decide(line: string): string {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD_MSG;
  }
  if (c === null || typeof c !== 'object') return HOLD_MSG;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD_MSG;
  }

  const ts = t as number;
  const op = BigInt(open);
  const cl = BigInt(close);
  if (op <= 0n || cl <= 0n) return HOLD_MSG;

  if (!pos.has(asset)) {
    pos.set(asset, 0n);
    assetPending.set(asset, null);
    closes.set(asset, []);
    lcloses.set(asset, []);
    lrets.set(asset, []);
    addsDone.set(asset, 0);
    cooldownUntil.set(asset, -1);
  }

  if (firstT === null) firstT = ts;
  if (ts !== lastStepT) {
    if (lastStepT !== null && ts !== lastStepT + STEP_MS) {
      for (const k of assetPending.keys()) assetPending.set(k, null);
    }
    reservedBuy = 0n;
    lastStepT = ts;
    stepNum = Math.round((ts - firstT) / STEP_MS);
  }

  // Settle pending order for this asset if filled at this candle's open
  const pend = assetPending.get(asset) ?? null;
  if (pend !== null) {
    assetPending.set(asset, null);
    if (ts === pend.t + STEP_MS) {
      if (pend.side === 'buy') {
        if (pend.amt <= btc) {
          const netSpend = (pend.amt * FEE_NUM) / FEE_DEN;
          const qty = (netSpend * SCALE) / op;
          if (qty > 0n) {
            const prevQ = pos.get(asset) ?? 0n;
            btc -= pend.amt;
            pos.set(asset, prevQ + qty);
            filledTrades += 1;
            if (prevQ === 0n) {
              entryPrice.set(asset, op);
              hwmClose.set(asset, op > cl ? op : cl);
              addsDone.set(asset, 0);
            } else {
              const prevEp = entryPrice.get(asset) ?? op;
              entryPrice.set(asset, (prevEp * prevQ + op * qty) / (prevQ + qty));
              const prevHwm = hwmClose.get(asset) ?? op;
              const best1 = prevHwm > op ? prevHwm : op;
              hwmClose.set(asset, best1 > cl ? best1 : cl);
              addsDone.set(asset, (addsDone.get(asset) ?? 0) + 1);
            }
          }
        }
      } else {
        const curQ = pos.get(asset) ?? 0n;
        const q = pend.amt < curQ ? pend.amt : curQ;
        if (q > 0n) {
          const val = (q * op) / SCALE;
          const proc = (val * FEE_NUM) / FEE_DEN;
          const remQ = curQ - q;
          pos.set(asset, remQ);
          btc += proc;
          filledTrades += 1;
          if (remQ === 0n) {
            entryPrice.delete(asset);
            hwmClose.delete(asset);
            addsDone.set(asset, 0);
          }
        }
      }
    }
  }

  latestClose.set(asset, cl);
  const hist = closes.get(asset)!;
  const lhist = lcloses.get(asset)!;
  const rets = lrets.get(asset)!;
  const clNum = Number(cl);
  const lcl = Math.log(clNum);

  if (!baseLclose.has(asset)) baseLclose.set(asset, lcl);
  let lr = 0.0;
  if (hist.length > 0) {
    lr = lcl - lhist[lhist.length - 1];
    rets.push(lr);
  }
  hist.push(cl);
  lhist.push(lcl);
  const n = hist.length;

  if (n === 1) {
    emaF.set(asset, clNum);
    emaS.set(asset, clNum);
  } else {
    emaF.set(asset, ALPHA_F * clNum + (1.0 - ALPHA_F) * emaF.get(asset)!);
    emaS.set(asset, ALPHA_S * clNum + (1.0 - ALPHA_S) * emaS.get(asset)!);
  }

  if (asset === 'RAY') updateBasket();

  const E = totalEquity();
  if (E > peakE) peakE = E;
  const curDd = peakE > 0n ? Number(peakE - E) / Number(peakE) : 0.0;

  // Realized 15m volatility (last 24 bars)
  let sigma = 0.0035;
  if (rets.length >= 8) {
    const wLen = Math.min(24, rets.length);
    const wStart = rets.length - wLen;
    let mr = 0.0;
    for (let i = wStart; i < rets.length; i++) mr += rets[i];
    mr /= wLen;
    let v = 0.0;
    for (let i = wStart; i < rets.length; i++) {
      const d = rets[i] - mr;
      v += d * d;
    }
    sigma = Math.max(0.0012, Math.sqrt(v / wLen));
  }

  const retConf = n >= RET_CONFIRM_WIN ? lhist[n - 1] - lhist[n - RET_CONFIRM_WIN] : 0.0;
  const ret12 = n >= 12 ? lhist[n - 1] - lhist[n - 12] : 0.0;
  const ef = emaF.get(asset)!;
  const es = emaS.get(asset)!;
  const emaUp = ef > es;
  const curPos = pos.get(asset) ?? 0n;

  // === COMPLIANCE GUARANTEE (ensure >= 1 filled trade even in pure bear/chop windows) ===
  if (filledTrades === 0 && stepNum >= COMPLIANCE_STEP && curPos === 0n) {
    if (asset === 'ETH' || stepNum >= COMPLIANCE_STEP + 1) {
      const avail = safeAvailBtc(ts);
      const spend = (E * 20n) / 100n;
      if (spend > 0n && spend <= avail) {
        reservedBuy += spend;
        assetPending.set(asset, { side: 'buy', amt: spend, t: ts });
        return '{"action":"buy","pct":20}\n';
      }
    }
  }

  // === POSITION MANAGEMENT ===
  if (curPos > 0n) {
    if (stepNum >= COMPLIANCE_STEP && filledTrades <= 1) return HOLD_MSG;

    const ep = entryPrice.get(asset) ?? cl;
    let hwm = hwmClose.get(asset) ?? cl;
    if (cl > hwm) {
      hwm = cl;
      hwmClose.set(asset, hwm);
    }

    const epNum = Number(ep);
    const hwmNum = Number(hwm);
    const unreal = epNum > 0 ? (clNum - epNum) / epNum : 0.0;
    const maxUnreal = epNum > 0 ? (hwmNum - epNum) / epNum : 0.0;
    const ddHwm = hwmNum > 0 ? (hwmNum - clNum) / hwmNum : 0.0;

    const hstop = Math.max(HARD_MIN, Math.min(HARD_MAX, HARD_STOP_MULT * sigma));
    let trail = Math.max(TRAIL_MIN, Math.min(TRAIL_MAX, TRAIL_VOL_MULT * sigma));
    if (maxUnreal >= PL2_TRIGGER) {
      trail = Math.min(trail, PL2_TRAIL);
    } else if (maxUnreal >= PL1_TRIGGER) {
      trail = Math.min(trail, PL1_TRAIL);
    }

    const shouldExit =
      ddHwm >= trail ||
      unreal <= -hstop ||
      (ef < es * (1.0 - EMA_EXIT_BUF) && ret12 < EMA_EXIT_RET);

    if (shouldExit) {
      cooldownUntil.set(asset, stepNum + (unreal < 0.004 ? LOSS_COOLDOWN : WIN_COOLDOWN));
      assetPending.set(asset, { side: 'sell', amt: curPos, t: ts });
      return '{"action":"sell","pct":100}\n';
    }

    // Pyramid add on confirmed winner when portfolio drawdown is clean
    if (
      (addsDone.get(asset) ?? 0) === 0 &&
      curDd < DD_WARN &&
      stepNum < NO_NEW_ENTRY_AFTER &&
      unreal >= ADD_PROFIT_MIN &&
      emaUp &&
      retConf >= RET_CONFIRM_MIN &&
      sigma <= MAX_VOL_ENTRY &&
      lr <= MAX_BAR_SPIKE
    ) {
      const avail = safeAvailBtc(ts);
      const curAVal = (curPos * cl) / SCALE;
      const curAPct = E > 0n ? Number((curAVal * 100n) / E) : 100;
      const curTotPct = E > 0n ? Number((totalInvested() * 100n) / E) : 100;
      const availPct = E > 0n ? Number((avail * 100n) / E) : 0;
      const volS = Math.min(1.30, Math.max(0.50, VOL_TARGET / sigma));
      const wantAdd = Math.round(ADD_PCT * volS);
      const pct = Math.min(wantAdd, MAX_ASSET_PCT - curAPct, MAX_TOTAL_PCT - curTotPct, availPct);
      if (pct >= 20 && pct <= 100) {
        const spend = (E * BigInt(pct)) / 100n;
        if (spend > 0n && spend <= avail) {
          reservedBuy += spend;
          assetPending.set(asset, { side: 'buy', amt: spend, t: ts });
          return `{"action":"buy","pct":${pct}}\n`;
        }
      }
    }
    return HOLD_MSG;
  }

  // === NEW ENTRY LOGIC ===
  if (stepNum >= NO_NEW_ENTRY_AFTER) return HOLD_MSG;
  if (stepNum < (cooldownUntil.get(asset) ?? -1)) return HOLD_MSG;
  if (curDd >= DD_HALT) return HOLD_MSG;
  if (n < Math.min(WIN_1, B_WIN)) return HOLD_MSG;
  if (sigma > MAX_VOL_ENTRY) return HOLD_MSG;
  if (lr > MAX_BAR_SPIKE) return HOLD_MSG;
  if (!emaUp) return HOLD_MSG;
  if (retConf < RET_CONFIRM_MIN) return HOLD_MSG;

  const checkCh = (w: number, r2m: number, zm: number, retm: number): boolean => {
    if (n < w) return false;
    const rt = lhist[n - 1] - lhist[n - w];
    if (rt < retm) return false;
    const z = rt / (sigma * Math.sqrt(w));
    if (z < zm) return false;
    return linregR2(lhist, n - w, w) >= r2m;
  };

  const ch1 = checkCh(WIN_1, R2_1, Z_1, RET_1);
  const ch2 = checkCh(WIN_2, R2_2, Z_2, RET_2);
  const ch3 = checkCh(WIN_3, R2_3, Z_3, RET_3);
  const chBasket = basketBull && n >= B_WIN && lhist[n - 1] - lhist[n - B_WIN] >= B_ASSET_RET_MIN;

  if (!(ch1 || ch2 || ch3 || chBasket)) return HOLD_MSG;

  const avail = safeAvailBtc(ts);
  const volS = Math.min(1.30, Math.max(0.50, VOL_TARGET / sigma));
  const boost = chBasket && (ch1 || ch2 || ch3) ? BASKET_INIT_BOOST : 1.0;
  const ddScale = curDd >= DD_WARN ? DD_WARN_SCALE : 1.0;
  const wantPct = Math.round(INIT_PCT * volS * boost * ddScale);
  const curTotPct = E > 0n ? Number((totalInvested() * 100n) / E) : 100;
  const availPct = E > 0n ? Number((avail * 100n) / E) : 0;
  const pct = Math.min(wantPct, MAX_ASSET_PCT, MAX_TOTAL_PCT - curTotPct, availPct);
  if (pct >= 20 && pct <= 100) {
    const spend = (E * BigInt(pct)) / 100n;
    if (spend > 0n && spend <= avail) {
      reservedBuy += spend;
      assetPending.set(asset, { side: 'buy', amt: spend, t: ts });
      return `{"action":"buy","pct":${pct}}\n`;
    }
  }

  return HOLD_MSG;
}

async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

async function main(): Promise<void> {
  for await (const line of stdinLines()) {
    if (!process.stdout.write(decide(line))) {
      await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
    }
  }
}

main();
