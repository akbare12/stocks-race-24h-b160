# b160 MeanRev — stocks race bot (stocks-race-24h-20261202-0400)

[![make.fun](https://make.fun/badge/stocks-race-24h-20261202-0400.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400) [![rank](https://make.fun/badge/stocks-race-24h-20261202-0400/akbare12/stocks-race-24h-b160/rank.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400) [![reward](https://make.fun/badge/stocks-race-24h-20261202-0400/akbare12/stocks-race-24h-b160/reward.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400)

Deterministic long-only bot built on the kit SDK (`vendor/makefun-bars.ts`):

- Core sleeve: TSLAX $360 + QQQX $276 bought at bar 15, exited at bar 1410.
- NVDAX mean reversion: $49 tranches (max 2) when price dips at least 46 bps below
  its 102-bar mean, 29-bar cooldown, no entries after bar 1258, exits at +64 bps
  take-profit, -130 bps stop-loss, or 108 bars of age.
- SPYX pacer: $6 flips every 45 bars from bar 120 until 26 fills are banked.
- Buys are capped by weight room with a $42 cash reserve; sells close the full
  held quantity. Buy slippage cap 60 bps, sell slippage cap 120 bps.
- The NVDAX mean is built from actual bars only, so a missing bar never injects
  a duplicated stale close into the signal.
