import { describe, expect, it } from "vitest";
import {
  buildPortfolioCurve,
  coinsHeldSince,
  pickTimeframe,
  simulationStart,
  windowStart,
  type CurvePoint,
} from "../../../app/components/Simulation/portfolioCurve";
import type { Trade } from "../../../app/lib/features/simulation/simulationSlice";

const DAY = 86400;
const HOUR = 3600;
const T0 = 1_700_000_000;

function trade(
  coinId: string,
  type: "buy" | "sell",
  amount: number,
  priceAtTrade: number,
  time: number,
): Trade {
  return {
    id: `${coinId}-${time}`,
    coinId,
    coinName: coinId,
    coinSymbol: coinId,
    coinImage: "",
    type,
    amount,
    priceAtTrade,
    total: amount * priceAtTrade,
    date: new Date(time * 1000).toISOString(),
  };
}

const valueAt = (curve: CurvePoint[], time: number) =>
  curve.find((p) => p.time === time)?.value;

// 10 000 € → J1 buy 0.1 BTC @ 50 000 → J2 BTC @ 60 000 → J3+1h buy 10 SOL @ 100
// → J4 BTC @ 45 000, SOL @ 90. Trades are stored newest first, like the slice.
const trades = [
  trade("solana", "buy", 10, 100, T0 + 3 * DAY + HOUR),
  trade("bitcoin", "buy", 0.1, 50000, T0 + DAY),
];
const prices = {
  bitcoin: [
    { time: T0 + DAY, value: 50000 },
    { time: T0 + 2 * DAY, value: 60000 },
    { time: T0 + 3 * DAY, value: 60000 },
    { time: T0 + 4 * DAY, value: 45000 },
  ],
  solana: [{ time: T0 + 4 * DAY, value: 90 }],
};
const base = {
  trades,
  initialBalance: 10000,
  from: T0,
  now: T0 + 4 * DAY + HOUR,
  liveValue: 9400,
  multiplier: 1,
  prices,
};

describe("buildPortfolioCurve", () => {
  it("values the portfolio at market price between trades", () => {
    const curve = buildPortfolioCurve(base);

    expect(valueAt(curve, T0 + 2 * DAY)).toBe(11000);
  });

  it("values the coins that are not traded at market price on a trade", () => {
    const curve = buildPortfolioCurve(base);

    // 4 000 cash + 0.1 BTC × 60 000 + 10 SOL × 100, not BTC at its 50 000 cost
    expect(valueAt(curve, T0 + 3 * DAY + HOUR)).toBe(11000);
  });

  it("starts with the initial capital and ends with the live value", () => {
    const curve = buildPortfolioCurve(base);

    expect(curve[0]).toEqual({ time: T0, value: 10000 });
    expect(curve.at(-1)).toEqual({ time: T0 + 4 * DAY + HOUR, value: 9400 });
  });

  it("draws one point per moment, in time order", () => {
    const curve = buildPortfolioCurve(base);

    expect(curve).toEqual([
      { time: T0, value: 10000 },
      { time: T0 + DAY, value: 10000 },
      { time: T0 + 2 * DAY, value: 11000 },
      { time: T0 + 3 * DAY, value: 11000 },
      { time: T0 + 3 * DAY + HOUR, value: 11000 },
      { time: T0 + 4 * DAY, value: 9400 },
      { time: T0 + 4 * DAY + HOUR, value: 9400 },
    ]);
  });

  it("adds the cash of a sale and keeps the rest at market price", () => {
    const curve = buildPortfolioCurve({
      ...base,
      trades: [
        trade("bitcoin", "sell", 0.05, 60000, T0 + 2 * DAY),
        trade("bitcoin", "buy", 0.1, 50000, T0 + DAY),
      ],
      prices: { bitcoin: [{ time: T0 + 3 * DAY, value: 70000 }] },
    });

    // 5 000 + 3 000 cash + 0.05 BTC × 70 000
    expect(valueAt(curve, T0 + 3 * DAY)).toBe(11500);
  });

  it("starts at the window start with what was held then", () => {
    const curve = buildPortfolioCurve({ ...base, from: T0 + 2 * DAY });

    expect(curve[0]).toEqual({ time: T0 + 2 * DAY, value: 11000 });
    expect(curve.every((p) => p.time >= T0 + 2 * DAY)).toBe(true);
  });

  it("uses the first price sample when the history starts just after the window", () => {
    // A 1-week history starts a few hours after "now − 7 days": the BTC fill
    // 13 days earlier is a worse guess than the first sample.
    const curve = buildPortfolioCurve({
      ...base,
      from: T0 + 2 * DAY - HOUR,
      prices: {
        bitcoin: prices.bitcoin.slice(1),
        solana: prices.solana,
      },
    });

    expect(curve[0]).toEqual({ time: T0 + 2 * DAY - HOUR, value: 11000 });
  });

  it("keeps the trade price when it is closer than the first price sample", () => {
    const curve = buildPortfolioCurve({
      ...base,
      from: T0 + DAY + HOUR,
      prices: { bitcoin: prices.bitcoin.slice(2) },
    });

    // BTC bought @ 50 000 an hour before; its history starts 2 days later
    expect(curve[0]).toEqual({ time: T0 + DAY + HOUR, value: 10000 });
  });

  it("falls back to the last trade price for a coin without history", () => {
    const curve = buildPortfolioCurve({ ...base, prices: {} });

    // BTC stays at its 50 000 fill price: 4 000 + 5 000 + 1 000
    expect(valueAt(curve, T0 + 3 * DAY + HOUR)).toBe(10000);
    expect(curve.map((p) => p.time)).toEqual([
      T0,
      T0 + DAY,
      T0 + 3 * DAY + HOUR,
      T0 + 4 * DAY + HOUR,
    ]);
  });

  it("converts the EUR cash and fills, not the prices already in the display currency", () => {
    const curve = buildPortfolioCurve({
      ...base,
      trades: [trade("bitcoin", "buy", 0.1, 50000, T0 + DAY)],
      multiplier: 1.1,
      prices: { bitcoin: [{ time: T0 + 2 * DAY, value: 66000 }] },
    });

    expect(curve[0].value).toBeCloseTo(11000);
    // 5 000 € × 1.1 + 0.1 BTC × 66 000 $
    expect(valueAt(curve, T0 + 2 * DAY)).toBeCloseTo(12100);
  });

  it("ignores price samples outside the window", () => {
    const curve = buildPortfolioCurve({
      ...base,
      now: T0 + 3 * DAY + 2 * HOUR,
      liveValue: 11000,
    });

    expect(curve.some((p) => p.time === T0 + 4 * DAY)).toBe(false);
    expect(curve.at(-1)?.time).toBe(T0 + 3 * DAY + 2 * HOUR);
  });
});

describe("simulationStart", () => {
  it("is the first snapshot of the simulation", () => {
    expect(simulationStart(new Date(T0 * 1000).toISOString(), trades)).toBe(T0);
  });

  it("is the first trade when the save predates the snapshots", () => {
    expect(simulationStart(undefined, trades)).toBe(T0 + DAY);
    // initSimulation dates a missing snapshot "now", after the old trades
    const late = new Date((T0 + 9 * DAY) * 1000).toISOString();
    expect(simulationStart(late, trades)).toBe(T0 + DAY);
  });

  it("is unknown without snapshot nor trade", () => {
    expect(simulationStart(undefined, [])).toBe(Infinity);
  });
});

describe("windowStart", () => {
  const now = T0 + 10 * DAY;

  it("is the start of the period when the simulation is older", () => {
    expect(windowStart(T0, now, 7 * DAY)).toBe(T0 + 3 * DAY);
  });

  it("is the start of the simulation when it is younger than the period", () => {
    expect(windowStart(T0 + 8 * DAY, now, 7 * DAY)).toBe(T0 + 8 * DAY);
    expect(windowStart(T0, now, Infinity)).toBe(T0);
  });

  it("is now when the start is unknown", () => {
    expect(windowStart(Infinity, now, Infinity)).toBe(now);
  });
});

describe("pickTimeframe", () => {
  it("picks the shortest history that covers the span", () => {
    expect(pickTimeframe(12 * HOUR)).toBe("1d");
    expect(pickTimeframe(DAY)).toBe("1d");
    expect(pickTimeframe(3 * DAY)).toBe("1w");
    expect(pickTimeframe(20 * DAY)).toBe("1m");
    expect(pickTimeframe(90 * DAY)).toBe("1y");
    expect(pickTimeframe(800 * DAY)).toBe("1y");
  });
});

describe("coinsHeldSince", () => {
  it("lists the coins held at some point after the given time", () => {
    const history = [
      trade("solana", "buy", 1, 100, T0 + 4 * DAY),
      trade("bitcoin", "sell", 0.1, 60000, T0 + 2 * DAY),
      trade("ethereum", "buy", 1, 2000, T0 + DAY),
      trade("bitcoin", "buy", 0.1, 50000, T0 + DAY),
    ];

    expect(coinsHeldSince(history, T0 + 3 * DAY).sort()).toEqual([
      "ethereum",
      "solana",
    ]);
    expect(coinsHeldSince(history, T0).sort()).toEqual([
      "bitcoin",
      "ethereum",
      "solana",
    ]);
  });
});
