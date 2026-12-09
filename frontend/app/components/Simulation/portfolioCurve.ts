import type { MarketViewState } from "@/app/lib/features/marketView/marketViewSlice";
import type { Trade } from "@/app/lib/features/simulation/simulationSlice";

/** One point of a curve: time in seconds, value in the display currency. */
export interface CurvePoint {
  time: number;
  value: number;
}

export type Timeframe = MarketViewState["selectedTimeFrame"];

const DAY = 86400;

/** The price histories the OHLC endpoint serves, shortest (finest candles) first. */
const TIMEFRAMES: [Timeframe, number][] = [
  ["1d", DAY],
  ["1w", 7 * DAY],
  ["1m", 30 * DAY],
  ["1y", 365 * DAY],
];

/** The shortest price history that covers the span, for the finest candles. */
export function pickTimeframe(spanSeconds: number): Timeframe {
  return TIMEFRAMES.find(([, length]) => spanSeconds <= length)?.[0] ?? "1y";
}

/**
 * When the simulation started (seconds): its first snapshot, or its first
 * trade when that is older (saves from before the snapshots). Infinity when
 * neither is known.
 */
export function simulationStart(startDate: string | undefined, trades: Trade[]): number {
  const times = trades.map((t) => Date.parse(t.date) / 1000);
  if (startDate) times.push(Date.parse(startDate) / 1000);
  const known = times.filter(Number.isFinite);
  return known.length > 0 ? Math.floor(Math.min(...known)) : Infinity;
}

/** First moment of the curve: the period start, not before the simulation, not after now. */
export function windowStart(start: number, now: number, windowSeconds: number): number {
  return Math.min(now, Math.max(start, now - windowSeconds));
}

/** A trade as a move of coins and cash (EUR). */
interface Fill {
  time: number;
  coinId: string;
  quantity: number;
  cash: number;
  price: number;
}

/** The trades in time order (the slice stores them newest first). */
function toFills(trades: Trade[]): Fill[] {
  return trades
    .map((t) => {
      const sign = t.type === "buy" ? 1 : -1;
      return {
        time: Math.floor(Date.parse(t.date) / 1000),
        coinId: t.coinId,
        quantity: sign * t.amount,
        cash: -sign * t.total,
        price: t.priceAtTrade,
      };
    })
    .sort((a, b) => a.time - b.time);
}

/** The coins held at some point after `from`: held at `from`, or bought later. */
export function coinsHeldSince(trades: Trade[], from: number): string[] {
  const heldAtFrom = new Map<string, number>();
  const coins = new Set<string>();
  for (const f of toFills(trades)) {
    if (f.time <= from) {
      heldAtFrom.set(f.coinId, (heldAtFrom.get(f.coinId) ?? 0) + f.quantity);
    } else if (f.quantity > 0) {
      coins.add(f.coinId);
    }
  }
  for (const [coinId, quantity] of heldAtFrom) {
    if (quantity > 0) coins.add(coinId);
  }
  return [...coins];
}

/** The last point at or before `time` (the list is in time order). */
function lastAtOrBefore(series: CurvePoint[], time: number): CurvePoint | undefined {
  let lo = 0;
  let hi = series.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (series[mid].time <= time) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return series[found];
}

/**
 * A coin's price at `time`: the more recent of its last price sample and its
 * last trade (the trade wins a tie). Before its history starts (a 1-week
 * history begins a few hours after "now − 7 days"), the nearest known price:
 * the first sample or the last trade, whichever is closer in time.
 */
function priceAt(samples: CurvePoint[], trades: CurvePoint[], time: number): number {
  const sample = lastAtOrBefore(samples, time);
  const trade = lastAtOrBefore(trades, time);
  if (sample) return trade && trade.time >= sample.time ? trade.value : sample.value;
  const first = samples[0];
  if (!trade) return first?.value ?? 0;
  return first && first.time - time < time - trade.time ? first.value : trade.value;
}

export interface CurveInput {
  /** The trades as stored: EUR, any order. */
  trades: Trade[];
  /** Starting capital, in EUR. */
  initialBalance: number;
  /** Time of the first point: start of the simulation or of the period. */
  from: number;
  /** Time of the last point, which takes the live value. */
  now: number;
  /** Current portfolio value, in the display currency. */
  liveValue: number;
  /** EUR → display currency. */
  multiplier: number;
  /** Price history of each coin, in the display currency, in time order. */
  prices: Record<string, CurvePoint[]>;
}

/** Trade prices per coin, EUR → display currency, in time order. */
function tradePricesByCoin(fills: Fill[], multiplier: number): Map<string, CurvePoint[]> {
  const byCoin = new Map<string, CurvePoint[]>();
  for (const f of fills) {
    const list = byCoin.get(f.coinId) ?? [];
    list.push({ time: f.time, value: f.price * multiplier });
    byCoin.set(f.coinId, list);
  }
  return byCoin;
}

/**
 * The moments the curve needs a point at, in time order: `from`, then every
 * trade and price sample strictly between `from` and `now`.
 */
function curveTimes(
  fills: Fill[],
  prices: Record<string, CurvePoint[]>,
  from: number,
  now: number,
): number[] {
  const times = new Set<number>([from]);
  const candidates = [
    ...fills.map((f) => f.time),
    ...Object.values(prices).flatMap((series) => series.map((p) => p.time)),
  ];
  for (const time of candidates) {
    if (time > from && time < now) times.add(time);
  }
  return [...times].sort((a, b) => a - b);
}

/**
 * The portfolio value over time, rebuilt from the trades and the coins' price
 * history: at each moment, cash + Σ quantity × the coin's price then (see
 * `priceAt`). One point at `from`, one at each trade and price sample until
 * `now`, then the live value at `now`.
 */
export function buildPortfolioCurve({
  trades,
  initialBalance,
  from,
  now,
  liveValue,
  multiplier,
  prices,
}: CurveInput): CurvePoint[] {
  const fills = toFills(trades);
  const tradePrices = tradePricesByCoin(fills, multiplier);

  // Cash plus the coins held, at `time`, in the display currency.
  const valueAt = (cash: number, quantities: Map<string, number>, time: number) => {
    let value = cash * multiplier;
    for (const [coinId, quantity] of quantities) {
      if (quantity <= 0) continue;
      value += quantity * priceAt(prices[coinId] ?? [], tradePrices.get(coinId) ?? [], time);
    }
    return value;
  };

  let cash = initialBalance;
  const quantities = new Map<string, number>();
  let next = 0;
  const points: CurvePoint[] = [];
  for (const time of curveTimes(fills, prices, from, now)) {
    // Apply every trade made up to this moment.
    for (; next < fills.length && fills[next].time <= time; next++) {
      const f = fills[next];
      cash += f.cash;
      quantities.set(f.coinId, (quantities.get(f.coinId) ?? 0) + f.quantity);
    }
    points.push({ time, value: valueAt(cash, quantities, time) });
  }

  const lastTime = points.at(-1)?.time ?? now;
  points.push({ time: Math.max(now, lastTime + 1), value: liveValue });
  return points;
}
