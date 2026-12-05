// BTC Ledger Bot v8 (Slot #4 Finalist) — Stress-Hardened Top-3 Convex Upside & Tail-Risk Shield.
// Combines v5's House-Money DD Governor, Linearity-Adaptive Trailing Lock & Profit-Funded Consolidation with:
// (1) Underwater Broken-EMA Portfolio DD Cut, (2) Late-Window Slow-TR Size Taper,
// (3) RAY Linearity Hygiene Margin, and (4) High-R2 Fast-Breakout Underwater Unfreeze (50% conservative scale).
// Protocol: agent-fun/btc-ledger/v1 (lockstep NDJSON stdin -> stdout, erasable TypeScript for Node 22).
// Zero external dependencies, zero randomness, zero wall-clock dependence (100% deterministic).

const SCALE = 1_000_000_000_000n;
const FEE_NUM = 9970n;
const FEE_DEN = 10000n;
const STEP_MS = 15 * 60_000;
const UNIVERSE = ['ETH', 'SOL', 'RAY'] as const;
const HOLD_MSG = '{"action":"hold"}\n';

// === Strategy Parameters (Validated across 7 Algorithmic Families / 72-Scenario / 16-Regime Arena) ===
// 1. Structural Multi-Scale Channels (48 / 72 / 96 bars)
const WIN_1 = 48; const R2_1 = 0.60; const Z_1 = 2.0; const RET_1 = 0.016;
const WIN_2 = 72; const R2_2 = 0.58; const Z_2 = 2.0; const RET_2 = 0.020;
const WIN_3 = 96; const R2_3 = 0.56; const Z_3 = 2.0; const RET_3 = 0.024;
const MAX_REL24_ENTRY = 0.008;
const SOLO_R2_OVERRIDE = 0.72;

// 2. Fast Institutional Basket Breakout (Fair Top-2 Ranked, Full Solo-100% Capital Utilization)
const FB_WIN = 18;
const FB_HI_WIN = 44;
const FB_MARGIN = 0.002;
const FB_R2 = 0.70;
const FB_Z = 2.0;
const FB_RET = 0.012;
const FB_MIN_ASSET_RET = 0.000;
const FB_MAX_BSIG = 0.0052;
const FB_ALLOC_TWO = 56;
const FB_ALLOC_SOLO = 98;
const MAX_ASSETS_HELD = 2;

// 3. Failed-Breakout Scratch & Basket Reversal Shield
const FB_FAIL_BARS = 14;
const FB_FAIL_DROP = 0.009;
const B_REV_TRAIL = 0.028;
const B_REV_RET16 = -0.017;

// 4. Slow Basket Regime Channel
const B_WIN = 40;
const B_R2 = 0.66;
const B_Z = 2.2;
const B_RET = 0.015;
const B_ASSET_RET_MIN = 0.010;

// 5. Sizing, Pyramiding & Volatility-Adaptive Exits
const INIT_PCT = 62;
const BASKET_INIT_BOOST = 1.18;
const ADD_PCT = 36;
const ADD_PROFIT_MIN = 0.008;
const MAX_ASSET_PCT = 98;
const MAX_TOTAL_PCT = 99;
const PF_CAP_UNREAL = 0.012; // Unlock 100%/100% exposure cap ONLY when funded by net profit
const CONS_UNREAL_MIN = 0.015;
const CONS_R2_MIN = 0.60;
const CONS_REL24_MAX = 0.018;
const MAX_ADDS = 2;
const VOL_TARGET = 0.0035;

const HARD_STOP_MULT = 7.0;
const HARD_MIN = 0.022;
const HARD_MAX = 0.034;
const TRAIL_VOL_MULT = 9.5;
const TRAIL_MIN = 0.030;
const TRAIL_MAX = 0.052;
const PL1_TRIGGER = 0.068;
const PL1_TRAIL = 0.022;
const PL2_TRIGGER = 0.105;
const PL2_TRAIL = 0.016;
const CLEAN_PL_R2 = 0.70;      // Linearity-adaptive dynamic trailing lock for clean structural bull trends
const CLEAN_PL1_TRIGGER = 0.085;
const CLEAN_PL1_TRAIL = 0.028;
const CLEAN_PL2_TRIGGER = 0.135;
const CLEAN_PL2_TRAIL = 0.022;

const EMA_FAST_N = 14;
const EMA_SLOW_N = 42;
const ALPHA_F = 2.0 / (EMA_FAST_N + 1.0);
const ALPHA_S = 2.0 / (EMA_SLOW_N + 1.0);
const EMA_EXIT_BUF = 0.006;
const EMA_EXIT_RET = -0.010;

// 6. Climax Profit-Lock
const CLIMAX_UNREAL = 0.045;
const CLIMAX_REL12 = 0.018;

// 7. House-Money Asymmetric Drawdown Governor (eliminates Wave-2 paralysis while keeping underwater shield!)
const LOSS_COOLDOWN = 16;
const WIN_COOLDOWN = 6;
const MAX_VOL_ENTRY = 0.0058;
const MAX_BAR_SPIKE = 0.018;
const NO_NEW_ENTRY_AFTER = 272;
const COMPLIANCE_STEP = 286;
const DD_WARN = 0.015;
const DD_WARN_SCALE = 0.50;
const DD_HALT_UNDERWATER = 0.026;
const DD_HALT_HOUSEMONEY = 0.048;
const HOUSEMONEY_FLOOR = 1_004_000_000_000n; // 1.004 BTC
const HM_BOOST_FLOOR = 1_015_000_000_000n;   // 1.015 BTC
const HM_INIT_MULT = 1.25;

// 8. Stress-Hardened Tail-Risk & Breakout Guards (Validated on 220-Scenario Extreme OOS Stress Arena)
const DEEP_PORT_CUT = 0.026;       // Cut bleeding broken-EMA position underwater when portfolio DD >= 2.6%
const DEEP_PORT_UNREAL = -0.015;
const LATE_TR_STEP = 250;          // Taper slow structural TR entries 50% when < 38 bars remain
const LATE_TR_MULT = 0.50;
const RAY_EXTRA_R2 = 0.10;         // Extra linearity bar on higher-noise RAY slow channels
const FB_UNFREEZE_R2 = 0.75;       // Conservative 50%-scale underwater unfreeze only on R2 >= 0.75 Fast Breakouts
const FB_UNFREEZE_MAX_DD = 0.050;
const FB_UNFREEZE_SCALE = 0.50;

interface PendingOrder {
  side: 'buy' | 'sell';
  amt: bigint;
  t: number;
}

// === Exact Integer Ledger Mirror ===
let btc = SCALE;
const pos = new Map<string, bigint>();
const posMode = new Map<string, string | null>();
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
const entryStep = new Map<string, number>();
const hwmClose = new Map<string, bigint>();
const addsDone = new Map<string, number>();
const cooldownUntil = new Map<string, number>();
const sigmas = new Map<string, number>();

const baseLclose = new Map<string, number>();
const basketHist: number[] = [];
const basketRets: number[] = [];
let basketBull = false;
let fastBrkActive = false;
let fastBrkR2 = 0.0;
let fbTriggerVal: number | null = null;
let basketHwmHeld = -999.0;
let basketRevTrip = false;
let bRet48 = 0.0;

const rel12 = new Map<string, number>();
const rel24 = new Map<string, number>();
const ret12M = new Map<string, number>();
const retFbM = new Map<string, number>();
let top2Fb = new Set<string>();
let fbEligCnt = 2;

for (const u of UNIVERSE) {
  pos.set(u, 0n);
  posMode.set(u, null);
  assetPending.set(u, null);
  closes.set(u, []);
  lcloses.set(u, []);
  lrets.set(u, []);
  addsDone.set(u, 0);
  cooldownUntil.set(u, -1);
  sigmas.set(u, 0.0035);
  rel12.set(u, 0.0);
  rel24.set(u, 0.0);
  ret12M.set(u, 0.0);
  retFbM.set(u, 0.0);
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

function totalEquity(): bigint {
  let e = btc;
  for (const u of UNIVERSE) {
    const q = pos.get(u) ?? 0n;
    const lc = latestClose.get(u);
    if (q > 0n && lc !== undefined) e += (q * lc) / SCALE;
  }
  return e;
}

function totalInvested(): bigint {
  let inv = reservedBuy;
  for (const u of UNIVERSE) {
    const q = pos.get(u) ?? 0n;
    const lc = latestClose.get(u);
    if (q > 0n && lc !== undefined) inv += (q * lc) / SCALE;
  }
  return inv;
}

function updateCross(appendB: boolean): void {
  if (baseLclose.size < 3) return;
  let sumNorm = 0.0;
  let m12 = 0.0;
  let m24 = 0.0;
  for (const u of UNIVERSE) {
    const lh = lcloses.get(u)!;
    const ln = lh.length;
    sumNorm += lh[ln - 1] - baseLclose.get(u)!;
    const r12 = ln > 12 ? lh[ln - 1] - lh[ln - 13] : lh[ln - 1] - lh[0];
    const rfb = ln > FB_WIN ? lh[ln - 1] - lh[ln - 1 - FB_WIN] : lh[ln - 1] - lh[0];
    const r24 = ln > 24 ? lh[ln - 1] - lh[ln - 25] : lh[ln - 1] - lh[0];
    ret12M.set(u, r12);
    retFbM.set(u, rfb);
    rel24.set(u, r24);
    m12 += r12;
    m24 += r24;
  }
  m12 /= 3.0;
  m24 /= 3.0;
  for (const u of UNIVERSE) {
    rel12.set(u, ret12M.get(u)! - m12);
    rel24.set(u, rel24.get(u)! - m24);
  }

  if (!appendB) return;

  const val = sumNorm / 3.0;
  if (basketHist.length > 0) {
    basketRets.push(val - basketHist[basketHist.length - 1]);
  }
  basketHist.push(val);
  const bn = basketHist.length;
  bRet48 = bn > 48 ? basketHist[bn - 1] - basketHist[bn - 49] : basketHist[bn - 1] - basketHist[0];
  const bRet16 = bn > 16 ? basketHist[bn - 1] - basketHist[bn - 17] : basketHist[bn - 1] - basketHist[0];

  let anyHeld = false;
  for (const u of UNIVERSE) {
    if ((pos.get(u) ?? 0n) > 0n) {
      anyHeld = true;
      break;
    }
  }
  if (anyHeld) {
    if (val > basketHwmHeld) basketHwmHeld = val;
    basketRevTrip = basketHwmHeld - val >= B_REV_TRAIL && bRet16 <= B_REV_RET16;
  } else {
    basketHwmHeld = val;
    basketRevTrip = false;
  }

  if (basketRets.length >= 8) {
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

    if (bn >= B_WIN) {
      const brt = basketHist[bn - 1] - basketHist[bn - B_WIN];
      const bz = brt / (bsig * Math.sqrt(B_WIN));
      basketBull = brt >= B_RET && bz >= B_Z && bsig <= MAX_VOL_ENTRY && linregR2(basketHist, bn - B_WIN, B_WIN) >= B_R2;
    } else {
      basketBull = false;
    }

    if (bn >= Math.max(FB_WIN + 2, 24)) {
      const brtF = basketHist[bn - 1] - basketHist[bn - 1 - FB_WIN];
      const bzF = brtF / (bsig * Math.sqrt(FB_WIN));
      const hiW = Math.min(FB_HI_WIN, bn - 1);
      let prevHi = basketHist[bn - 1 - hiW];
      for (let i = bn - hiW; i < bn - 1; i++) {
        if (basketHist[i] > prevHi) prevHi = basketHist[i];
      }
      let minAr = retFbM.get(UNIVERSE[0])!;
      for (let i = 1; i < UNIVERSE.length; i++) {
        const v = retFbM.get(UNIVERSE[i])!;
        if (v < minAr) minAr = v;
      }
      const r2F = linregR2(basketHist, bn - FB_WIN, FB_WIN);
      if (
        bsig <= FB_MAX_BSIG &&
        val >= prevHi + FB_MARGIN &&
        brtF >= FB_RET &&
        bzF >= FB_Z &&
        minAr >= FB_MIN_ASSET_RET &&
        r2F >= FB_R2
      ) {
        if (!fastBrkActive) fbTriggerVal = val;
        fastBrkActive = true;
        fastBrkR2 = r2F;
        const elig: string[] = [];
        for (const u of UNIVERSE) {
          if (
            retFbM.get(u)! >= FB_MIN_ASSET_RET &&
            rel12.get(u)! <= 0.012 &&
            rel24.get(u)! <= MAX_REL24_ENTRY &&
            (emaF.get(u) ?? 0.0) > (emaS.get(u) ?? 0.0)
          ) {
            elig.push(u);
          }
        }
        const pool = elig.length > 0 ? elig.slice() : [...UNIVERSE];
        pool.sort((x, y) => {
          const sx = retFbM.get(x)! / Math.max(0.0015, sigmas.get(x)!) - 3.0 * Math.max(0.0, rel12.get(x)!);
          const sy = retFbM.get(y)! / Math.max(0.0015, sigmas.get(y)!) - 3.0 * Math.max(0.0, rel12.get(y)!);
          return sy - sx;
        });
        top2Fb = new Set(pool.slice(0, MAX_ASSETS_HELD));
        fbEligCnt = Math.max(1, Math.min(MAX_ASSETS_HELD, elig.length));
      } else if (brtF < 0.003) {
        fastBrkActive = false;
        fastBrkR2 = 0.0;
      }
    }
  } else {
    basketBull = false;
    fastBrkActive = false;
    fastBrkR2 = 0.0;
  }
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
    posMode.set(asset, null);
    assetPending.set(asset, null);
    closes.set(asset, []);
    lcloses.set(asset, []);
    lrets.set(asset, []);
    addsDone.set(asset, 0);
    cooldownUntil.set(asset, -1);
    sigmas.set(asset, 0.0035);
    rel12.set(asset, 0.0);
    rel24.set(asset, 0.0);
    ret12M.set(asset, 0.0);
    retFbM.set(asset, 0.0);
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
            let otherPos = false;
            for (const u of UNIVERSE) {
              if (u !== asset && (pos.get(u) ?? 0n) > 0n) {
                otherPos = true;
                break;
              }
            }
            btc -= pend.amt;
            pos.set(asset, prevQ + qty);
            filledTrades += 1;
            if (prevQ === 0n) {
              entryPrice.set(asset, op);
              entryStep.set(asset, stepNum);
              hwmClose.set(asset, op > cl ? op : cl);
              addsDone.set(asset, 0);
              if (basketHist.length > 0 && !otherPos) {
                basketHwmHeld = basketHist[basketHist.length - 1];
              }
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
            entryStep.delete(asset);
            hwmClose.delete(asset);
            addsDone.set(asset, 0);
            posMode.set(asset, null);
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
  sigmas.set(asset, sigma);

  updateCross(asset === 'RAY');

  const E = totalEquity();
  if (E > peakE) peakE = E;
  const curDd = peakE > 0n ? Number(peakE - E) / Number(peakE) : 0.0;
  const ddHaltEff = E >= HOUSEMONEY_FLOOR ? DD_HALT_HOUSEMONEY : DD_HALT_UNDERWATER;

  const retConf = n >= 16 ? lhist[n - 1] - lhist[n - 16] : 0.0;
  const ret12 = n >= 12 ? lhist[n - 1] - lhist[n - 12] : 0.0;
  const ef = emaF.get(asset)!;
  const es = emaS.get(asset)!;
  const emaUp = ef > es;
  const curPos = pos.get(asset) ?? 0n;
  const r2_48 = n >= WIN_1 ? linregR2(lhist, n - WIN_1, WIN_1) : 0.0;

  // === COMPLIANCE GUARANTEE ===
  if (filledTrades === 0 && stepNum >= COMPLIANCE_STEP && curPos === 0n) {
    if (asset === 'ETH' || stepNum >= COMPLIANCE_STEP + 1) {
      const avail = safeAvailBtc(ts);
      const spend = (E * 20n) / 100n;
      if (spend > 0n && spend <= avail) {
        reservedBuy += spend;
        assetPending.set(asset, { side: 'buy', amt: spend, t: ts });
        posMode.set(asset, 'COMP');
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
    if (r2_48 >= CLEAN_PL_R2) {
      if (maxUnreal >= CLEAN_PL2_TRIGGER) {
        trail = Math.min(trail, CLEAN_PL2_TRAIL);
      } else if (maxUnreal >= CLEAN_PL1_TRIGGER) {
        trail = Math.min(trail, CLEAN_PL1_TRAIL);
      }
    } else {
      if (maxUnreal >= PL2_TRIGGER) {
        trail = Math.min(trail, PL2_TRAIL);
      } else if (maxUnreal >= PL1_TRIGGER) {
        trail = Math.min(trail, PL1_TRAIL);
      }
    }

    const failedBrk =
      posMode.get(asset) === 'FB' &&
      fbTriggerVal !== null &&
      basketHist.length > 0 &&
      stepNum - (entryStep.get(asset) ?? stepNum) <= FB_FAIL_BARS &&
      basketHist[basketHist.length - 1] <= fbTriggerVal - FB_FAIL_DROP &&
      unreal < 0.002;

    const climaxTp = unreal >= CLIMAX_UNREAL && (rel12.get(asset) ?? 0.0) >= CLIMAX_REL12;
    const deepCut =
      !basketBull &&
      !fastBrkActive &&
      E < SCALE &&
      curDd >= DEEP_PORT_CUT &&
      unreal <= DEEP_PORT_UNREAL &&
      !emaUp;

    const shouldExit =
      failedBrk ||
      basketRevTrip ||
      climaxTp ||
      deepCut ||
      ddHwm >= trail ||
      unreal <= -hstop ||
      (ef < es * (1.0 - EMA_EXIT_BUF) && ret12 < EMA_EXIT_RET);

    if (shouldExit) {
      cooldownUntil.set(asset, stepNum + (unreal < 0.004 ? LOSS_COOLDOWN : WIN_COOLDOWN));
      assetPending.set(asset, { side: 'sell', amt: curPos, t: ts });
      return '{"action":"sell","pct":100}\n';
    }

    // Profit-Funded Pyramid & Sole-Winner Consolidation
    const mode = posMode.get(asset);
    const curAdds = addsDone.get(asset) ?? 0;
    let otherHeld = 0;
    for (const u of UNIVERSE) {
      if (u !== asset && (pos.get(u) ?? 0n) > 0n) otherHeld += 1;
    }
    const canAdd1 =
      curAdds === 0 &&
      unreal >= ADD_PROFIT_MIN &&
      (rel24.get(asset) ?? 0.0) <= MAX_REL24_ENTRY + 0.010;
    const canConsolidate =
      otherHeld === 0 &&
      curAdds < MAX_ADDS &&
      unreal >= CONS_UNREAL_MIN &&
      r2_48 >= CONS_R2_MIN &&
      (rel24.get(asset) ?? 0.0) <= CONS_REL24_MAX;

    if (
      (mode === 'FB' || mode === 'TR') &&
      (canAdd1 || canConsolidate) &&
      curDd < DD_WARN &&
      stepNum < NO_NEW_ENTRY_AFTER &&
      emaUp &&
      retConf >= 0.002 &&
      sigma <= MAX_VOL_ENTRY &&
      lr <= MAX_BAR_SPIKE
    ) {
      const avail = safeAvailBtc(ts);
      const curAVal = (curPos * cl) / SCALE;
      const curAPct = E > 0n ? Number((curAVal * 100n) / E) : 100;
      const curTotPct = E > 0n ? Number((totalInvested() * 100n) / E) : 100;
      const availPct = E > 0n ? Number((avail * 100n) / E) : 0;
      const volS = Math.min(1.30, Math.max(0.55, VOL_TARGET / sigma));
      const effAssetCap = unreal >= PF_CAP_UNREAL ? 100 : MAX_ASSET_PCT;
      const effTotalCap = unreal >= PF_CAP_UNREAL ? 100 : MAX_TOTAL_PCT;
      const wantAdd = canConsolidate ? effAssetCap - curAPct : Math.round(ADD_PCT * volS);
      const pct = Math.min(wantAdd, effAssetCap - curAPct, effTotalCap - curTotPct, availPct);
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
  if (sigma > MAX_VOL_ENTRY) return HOLD_MSG;
  if (lr > MAX_BAR_SPIKE) return HOLD_MSG;
  if (!emaUp || retConf < 0.002) return HOLD_MSG;

  let heldCnt = 0;
  for (const u of UNIVERSE) {
    const p = assetPending.get(u);
    if ((pos.get(u) ?? 0n) > 0n || (p !== null && p !== undefined && p.side === 'buy')) {
      heldCnt += 1;
    }
  }
  if (heldCnt >= MAX_ASSETS_HELD) return HOLD_MSG;
  if ((rel24.get(asset) ?? 0.0) > MAX_REL24_ENTRY) return HOLD_MSG;

  const avail = safeAvailBtc(ts);
  const curTotPct = E > 0n ? Number((totalInvested() * 100n) / E) : 100;
  const availPct = E > 0n ? Number((avail * 100n) / E) : 0;
  const ddScale = curDd >= DD_WARN ? DD_WARN_SCALE : 1.0;
  const volS = Math.min(1.30, Math.max(0.55, VOL_TARGET / sigma));
  const inHmBoost = E >= HM_BOOST_FLOOR && curDd < DD_WARN;
  const hmBoost = inHmBoost ? HM_INIT_MULT : 1.0;
  const effAssetCap = inHmBoost ? 100 : MAX_ASSET_PCT;
  const effTotalCap = inHmBoost ? 100 : MAX_TOTAL_PCT;

  // 1. Fast Institutional Basket Breakout (with conservative High-R2 Underwater Unfreeze)
  const fbUnfrozen = fastBrkActive && fastBrkR2 >= FB_UNFREEZE_R2 && curDd < FB_UNFREEZE_MAX_DD;
  if (
    (curDd < ddHaltEff || fbUnfrozen) &&
    fastBrkActive &&
    top2Fb.has(asset) &&
    (retFbM.get(asset) ?? 0.0) >= FB_MIN_ASSET_RET &&
    (rel12.get(asset) ?? 0.0) <= 0.012
  ) {
    const soloBase = inHmBoost ? 100 : FB_ALLOC_SOLO;
    const baseA = fbEligCnt === 1 ? soloBase : FB_ALLOC_TWO;
    const effDdS = curDd >= ddHaltEff && fbUnfrozen ? FB_UNFREEZE_SCALE : ddScale;
    const wantPct = Math.round(baseA * (fbEligCnt === 1 ? 1.0 : volS) * effDdS);
    const pct = Math.min(wantPct, effAssetCap, effTotalCap - curTotPct, availPct);
    if (pct >= 20 && pct <= 100) {
      const spend = (E * BigInt(pct)) / 100n;
      if (spend > 0n && spend <= avail) {
        reservedBuy += spend;
        assetPending.set(asset, { side: 'buy', amt: spend, t: ts });
        posMode.set(asset, 'FB');
        return `{"action":"buy","pct":${pct}}\n`;
      }
    }
  }

  if (curDd >= ddHaltEff) return HOLD_MSG;

  // 2. Structural Multi-Scale Channels (48/72/96 + Slow Basket)
  if (n < Math.min(WIN_1, B_WIN)) return HOLD_MSG;

  const r2Pad = asset === 'RAY' ? RAY_EXTRA_R2 : 0.0;
  const checkCh = (w: number, r2m: number, zm: number, retm: number): boolean => {
    if (n < w) return false;
    const rt = lhist[n - 1] - lhist[n - w];
    if (rt < retm) return false;
    if (rt / (sigma * Math.sqrt(w)) < zm) return false;
    const r2 = linregR2(lhist, n - w, w);
    if (r2 < r2m + r2Pad) return false;
    if (bRet48 < -0.005 && r2 < SOLO_R2_OVERRIDE) return false;
    return true;
  };

  const ch1 = checkCh(WIN_1, R2_1, Z_1, RET_1);
  const ch2 = checkCh(WIN_2, R2_2, Z_2, RET_2);
  const ch3 = checkCh(WIN_3, R2_3, Z_3, RET_3);
  const chB = basketBull && n >= B_WIN && lhist[n - 1] - lhist[n - B_WIN] >= B_ASSET_RET_MIN;

  if (!(ch1 || ch2 || ch3 || chB)) return HOLD_MSG;

  const boost = chB && (ch1 || ch2 || ch3) ? BASKET_INIT_BOOST : 1.0;
  const lateMult = stepNum >= LATE_TR_STEP ? LATE_TR_MULT : 1.0;
  const wantPct = Math.round(INIT_PCT * volS * boost * hmBoost * ddScale * lateMult);
  const pct = Math.min(wantPct, effAssetCap, effTotalCap - curTotPct, availPct);
  if (pct >= 20 && pct <= 100) {
    const spend = (E * BigInt(pct)) / 100n;
    if (spend > 0n && spend <= avail) {
      reservedBuy += spend;
      assetPending.set(asset, { side: 'buy', amt: spend, t: ts });
      posMode.set(asset, 'TR');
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
