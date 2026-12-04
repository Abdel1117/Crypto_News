"use client";

import { useEffect, useState } from "react";
import { callOhlc } from "@/app/lib/api/crypto";
import type { Trade } from "@/app/lib/features/simulation/simulationSlice";
import {
  coinsHeldSince,
  pickTimeframe,
  windowStart,
  type CurvePoint,
} from "./portfolioCurve";

type OhlcRow = [number, number, number, number, number];

// One object, so a render without prices doesn't redraw the chart.
const NO_PRICES: Record<string, CurvePoint[]> = {};

interface Loaded {
  currency: string;
  prices: Record<string, CurvePoint[]>;
  approximate: boolean;
}

export interface HeldCoinPrices {
  /** Price history per coin, in the display currency: the close of each candle. */
  prices: Record<string, CurvePoint[]>;
  /** Some history could not be loaded: those coins keep their trade price. */
  approximate: boolean;
  /** Nothing loaded yet in this currency. */
  loading: boolean;
}

interface Options {
  trades: Trade[];
  /** Start of the simulation, in seconds. */
  start: number;
  /** Length of the period shown, in seconds (Infinity: since the start). */
  windowSeconds: number;
  currency: string;
}

/**
 * The price history of the coins held during the period, to rebuild the
 * portfolio curve: one OHLC request per coin (cached by the server), on the
 * shortest history that covers the period. A new period or trade keeps the
 * previous prices on screen until the new ones arrive.
 */
export function useHeldCoinPrices({
  trades,
  start,
  windowSeconds,
  currency,
}: Options): HeldCoinPrices {
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    const now = Math.floor(Date.now() / 1000);
    const from = windowStart(start, now, windowSeconds);
    const timeframe = pickTimeframe(now - from);
    const coinIds = coinsHeldSince(trades, from);
    let cancelled = false;

    // Never rejects: each request falls back to an empty history.
    void Promise.all(
      coinIds.map((id) =>
        callOhlc(currency, timeframe, id)
          .then((rows: unknown) =>
            Array.isArray(rows)
              ? (rows as OhlcRow[]).map((r) => ({
                  time: Math.floor(r[0] / 1000),
                  value: r[4],
                }))
              : [],
          )
          .catch(() => [] as CurvePoint[]),
      ),
    ).then((series) => {
      if (cancelled) return;
      const prices: Record<string, CurvePoint[]> = {};
      coinIds.forEach((id, i) => {
        if (series[i].length > 0) prices[id] = series[i];
      });
      setLoaded({
        currency,
        prices,
        approximate: series.some((s) => s.length === 0),
      });
    });

    return () => {
      cancelled = true;
    };
  }, [trades, start, windowSeconds, currency]);

  // Prices in another currency would mix units: wait for the new ones.
  const current = loaded?.currency === currency ? loaded : null;
  return {
    prices: current?.prices ?? NO_PRICES,
    approximate: current?.approximate ?? false,
    loading: current === null,
  };
}
