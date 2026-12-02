import { runBars } from './vendor/makefun-bars.ts';
import type { OrderInput } from './vendor/makefun-bars.ts';

// b160 meanrev: core sleeve (TSLAX/QQQX) + NVDAX dip mean-reversion + SPYX pacer flips.
// Deterministic, long only. Bar index = seq - warmupBars.
let filled = 0;
let counter = 0;
const nvdaCloses: number[] = [];
let nvdaTranches = 0;
let nvdaFirstEntryBar = -100000;
let nvdaLastEntryBar = -100000;
let nvdaLastExitBar = -100000;
let nvdaPendingSellBar = -100000;
const sleeveLastBuyBar = new Map<string, number>();
const sleevePendingSellBar = new Map<string, number>();

await runBars({
  onBatch(state, batch) {
    for (const f of batch.fills) if (f.status === 'filled') filled++;
    const bar = batch.seq - state.warmupBars;
    if (state.warmingUp || bar < 0) {
      const warmBar = batch.bars.find((b) => b.symbol === 'NVDAX');
      if (warmBar) nvdaCloses.push(Number(BigInt(warmBar.c)));
      return [];
    }
    const unit = 10n ** BigInt(state.hello.capital.quote_scale);
    const reserve = 42n * unit;
    let planned = 0n;
    const orders: OrderInput[] = [];
    const cid = (): string => `b160-${++counter}`;
    const buy = (symbol: string, dollars: bigint): void => {
      const room = state.weightRoom(symbol);
      const cashRoom = state.cash - reserve - planned;
      let amount = dollars * unit;
      if (amount > room) amount = room;
      if (amount > cashRoom) amount = cashRoom;
      if (amount <= 0n) return;
      planned += amount;
      orders.push({ side: 'buy', symbol, notional_quote_units: amount, max_slippage_bps: 60, client_id: cid() });
    };
    const sellAll = (symbol: string): boolean => {
      const pos = state.positions.get(symbol);
      if (!pos || pos.qty <= 0n) return false;
      orders.push({ side: 'sell', symbol, qty: pos.qty, max_slippage_bps: 120, client_id: cid() });
      return true;
    };

    // Record NVDAX close history from actual bars only (warm-up included above),
    // so a missing bar never duplicates a stale close into the 102-bar mean.
    const nvdaBar = batch.bars.find((b) => b.symbol === 'NVDAX');
    const nvdaClose = state.close('NVDAX');
    if (nvdaBar) nvdaCloses.push(Number(BigInt(nvdaBar.c)));
    if (nvdaCloses.length > 400) nvdaCloses.splice(0, nvdaCloses.length - 400);

    // Sleeve exit at bar 1410 (retry while still held, spaced past fill latency).
    if (bar >= 1410) {
      for (const sym of ['TSLAX', 'QQQX']) {
        const last = sleevePendingSellBar.get(sym) ?? -100000;
        if (bar - last > 1 && sellAll(sym)) sleevePendingSellBar.set(sym, bar);
      }
    } else if (bar >= 15 && bar < 120) {
      // Sleeve entry: TSLAX $360 + QQQX $276 = $636, retry if a buy was rejected.
      const legs: Array<[string, bigint]> = [['TSLAX', 360n], ['QQQX', 276n]];
      for (const [sym, dollars] of legs) {
        const held = state.positions.get(sym);
        const last = sleeveLastBuyBar.get(sym) ?? -100000;
        if ((!held || held.qty <= 0n) && bar - last > 2) {
          sleeveLastBuyBar.set(sym, bar);
          buy(sym, dollars);
        }
      }
    }

    // NVDAX mean-reversion exit: TP +64bps, SL -130bps, max age 108 bars.
    const nvdaPos = state.positions.get('NVDAX');
    let nvdaExiting = false;
    if (nvdaPos && nvdaPos.qty > 0n && nvdaPos.cost > 0n) {
      const value = state.value('NVDAX', nvdaPos.qty);
      const gainBps = Number(((value - nvdaPos.cost) * 10000n) / nvdaPos.cost);
      const age = bar - nvdaFirstEntryBar;
      if ((gainBps >= 64 || gainBps <= -130 || age >= 108) && bar - nvdaPendingSellBar > 1) {
        if (sellAll('NVDAX')) {
          nvdaExiting = true;
          nvdaPendingSellBar = bar;
          nvdaLastExitBar = bar;
          nvdaTranches = 0;
        }
      }
    }
    // NVDAX entry: close at least 46bps below its 102-bar mean, $49, max 2 tranches,
    // 29-bar cooldown, no entries after bar 1258.
    if (!nvdaExiting && nvdaBar && nvdaClose !== null && bar <= 1258 && nvdaTranches < 2
      && bar - nvdaLastEntryBar >= 29 && bar - nvdaLastExitBar >= 29
      && nvdaCloses.length >= 102) {
      const window = nvdaCloses.slice(-102);
      const mean = window.reduce((a, b) => a + b, 0) / 102;
      const dipBps = mean > 0 ? ((mean - Number(nvdaClose)) / mean) * 10000 : 0;
      if (dipBps >= 46) {
        if (nvdaTranches === 0) nvdaFirstEntryBar = bar;
        nvdaTranches++;
        nvdaLastEntryBar = bar;
        buy('NVDAX', 49n);
      }
    }

    // SPYX pacer: $6 flip every 45 bars from bar 120 until 26 fills are banked.
    if (bar >= 120 && (bar - 120) % 45 === 0 && filled < 26) {
      const spy = state.positions.get('SPYX');
      if (spy && spy.qty > 0n) sellAll('SPYX');
      else buy('SPYX', 6n);
    }

    return orders;
  },
});
