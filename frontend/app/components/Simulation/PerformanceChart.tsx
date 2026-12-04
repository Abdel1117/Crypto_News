"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AreaSeries,
  BaselineSeries,
  createChart,
  CrosshairMode,
  LineStyle,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import { useAppSelector } from "@/app/lib/hooks";
import { useTheme } from "@/app/context/Theme/ThemeContext";
import { callOhlc } from "@/app/lib/api/crypto";
import type { MarketViewState } from "@/app/lib/features/marketView/marketViewSlice";
import { CryptoMarketData } from "@/app/types/Crypto/Crypto";
import { hexToRgba } from "@/app/utils/Chart/hexToRgba";
import { usePortfolio } from "./usePortfolio";
import { buildPortfolioCurve, simulationStart, windowStart } from "./portfolioCurve";
import { useHeldCoinPrices } from "./useHeldCoinPrices";

type Period = "1w" | "1m" | "3m" | "all";

const PERIODS: { value: Period; label: string; full: string }[] = [
  { value: "1w", label: "1S", full: "1 semaine" },
  { value: "1m", label: "1M", full: "1 mois" },
  { value: "3m", label: "3M", full: "3 mois" },
  { value: "all", label: "Tout", full: "Tout l’historique" },
];

const DAY = 86400;
const PERIOD_SECONDS: Record<Period, number> = {
  "1w": 7 * DAY,
  "1m": 30 * DAY,
  "3m": 90 * DAY,
  all: Infinity,
};

// The OHLC endpoint knows 1d / 1w / 1m / 1y: 3M and "Tout" read the year.
const OHLC_TIMEFRAME: Record<Period, MarketViewState["selectedTimeFrame"]> = {
  "1w": "1w",
  "1m": "1m",
  "3m": "1y",
  all: "1y",
};

type Point = { time: UTCTimestamp; value: number };
type OhlcRow = [number, number, number, number, number];

/** Keeps the points inside the period, relative to the latest one. */
function clip(points: Point[], period: Period): Point[] {
  const last = points.at(-1);
  if (period === "all" || !last) return points;
  const from = last.time - PERIOD_SECONDS[period];
  return points.filter((p) => p.time >= from);
}

/** Fewer decimals as the price grows. */
function priceDigits(p: number): number {
  if (p < 1) return 4;
  return p < 100 ? 2 : 0;
}

interface PerformanceChartProps {
  coins: CryptoMarketData[];
  /** "card": titled panel with selectors (desktop); "compact": bare chart. */
  variant?: "card" | "compact";
}

/**
 * One chart for the portfolio value or, via the selector, the price of one of
 * the held coins.
 *
 * The portfolio curve is rebuilt from the trades and the coins' price history,
 * green above the starting capital and red below.
 */
export default function PerformanceChart({
  coins,
  variant = "card",
}: Readonly<PerformanceChartProps>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Area"> | ISeriesApi<"Baseline"> | null>(null);

  const { theme } = useTheme();
  const {
    trades,
    portfolioSnapshots,
    initialBalance: initialEur,
  } = useAppSelector((state) => state.simulation);
  const { multiplier, totalValue, initialBalance, positions, currency } =
    usePortfolio(coins);

  const [subject, setSubject] = useState<string>("portfolio");
  const [period, setPeriod] = useState<Period>("all");
  const [coinPoints, setCoinPoints] = useState<Point[]>([]);
  const [coinError, setCoinError] = useState(false);

  // A coin that was sold falls back to the portfolio.
  const activeSubject =
    subject === "portfolio" || positions.some((p) => p.coinId === subject)
      ? subject
      : "portfolio";
  const isPortfolio = activeSubject === "portfolio";

  const start = useMemo(
    () => simulationStart(portfolioSnapshots[0]?.date, trades),
    [portfolioSnapshots, trades],
  );
  const held = useHeldCoinPrices({
    trades,
    start,
    windowSeconds: PERIOD_SECONDS[period],
    currency,
  });

  useEffect(() => {
    if (activeSubject === "portfolio") return;
    let cancelled = false;
    callOhlc(currency, OHLC_TIMEFRAME[period], activeSubject)
      .then((rows: unknown) => {
        if (cancelled) return;
        const data = Array.isArray(rows) ? (rows as OhlcRow[]) : [];
        setCoinPoints(
          data.map((r) => ({
            time: Math.floor(r[0] / 1000) as UTCTimestamp,
            value: r[4],
          })),
        );
        setCoinError(data.length === 0);
      })
      .catch(() => {
        if (!cancelled) {
          setCoinPoints([]);
          setCoinError(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeSubject, period, currency]);

  // Build the chart once per theme / variant / kind of curve; data updates
  // don't recreate it.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const css = getComputedStyle(container);
    const token = (name: string) => css.getPropertyValue(name).trim();
    const accent = token("--n-accent");
    const muted = token("--n-neutral-500");
    const up = token("--n-up");
    const down = token("--n-down");

    const chart = createChart(container, {
      width: container.clientWidth,
      height: container.clientHeight,
      layout: {
        background: { color: "transparent" },
        textColor: muted,
        fontFamily: css.fontFamily,
        fontSize: variant === "compact" ? 10 : 11,
        attributionLogo: false,
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: hexToRgba(muted, 0.12) },
      },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false },
      crosshair: { mode: CrosshairMode.Magnet },
      handleScroll: variant === "card",
      handleScale: variant === "card",
      localization: {
        locale: "fr-FR",
        priceFormatter: (p: number) =>
          p.toLocaleString("fr-FR", {
            maximumFractionDigits: priceDigits(p),
          }),
      },
    });
    if (isPortfolio) {
      // Green above the starting capital, red below; the dashed line marks it,
      // so gain and loss don't rest on color alone.
      const series = chart.addSeries(BaselineSeries, {
        baseValue: { type: "price", price: initialBalance },
        lineWidth: 2,
        topLineColor: up,
        topFillColor1: hexToRgba(up, 0.26),
        topFillColor2: hexToRgba(up, 0.02),
        bottomLineColor: down,
        bottomFillColor1: hexToRgba(down, 0.02),
        bottomFillColor2: hexToRgba(down, 0.26),
        priceLineVisible: false,
        lastValueVisible: variant === "card",
      });
      series.createPriceLine({
        price: initialBalance,
        color: hexToRgba(muted, 0.8),
        lineStyle: LineStyle.Dashed,
        lineWidth: 1,
        // The title is only drawn with its axis label: too much for the compact chart.
        axisLabelVisible: variant === "card",
        title: variant === "card" ? "Capital de départ" : "",
      });
      seriesRef.current = series;
    } else {
      seriesRef.current = chart.addSeries(AreaSeries, {
        lineColor: accent,
        lineWidth: 2,
        topColor: hexToRgba(accent, 0.26),
        bottomColor: hexToRgba(accent, 0),
        priceLineStyle: LineStyle.Dashed,
        priceLineColor: hexToRgba(accent, 0.6),
        lastValueVisible: variant === "card",
      });
    }
    chartRef.current = chart;

    const observer = new ResizeObserver(([entry]) => {
      chart.resize(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, [theme, variant, isPortfolio, initialBalance]);

  useEffect(() => {
    const series = seriesRef.current;
    if (!series) return;
    let points: Point[] = [];
    if (!isPortfolio) {
      points = clip(coinPoints, period);
    } else if (!held.loading) {
      const now = Math.floor(Date.now() / 1000);
      points = buildPortfolioCurve({
        trades,
        initialBalance: initialEur,
        from: windowStart(start, now, PERIOD_SECONDS[period]),
        now,
        liveValue: totalValue,
        multiplier,
        prices: held.prices,
      }).map((p) => ({ time: p.time as UTCTimestamp, value: p.value }));
    }
    series.setData(points);
    chartRef.current?.timeScale().fitContent();
  }, [
    isPortfolio,
    coinPoints,
    period,
    held.loading,
    held.prices,
    trades,
    initialEur,
    start,
    totalValue,
    multiplier,
    theme,
    variant,
    initialBalance,
  ]);

  const chartLabel =
    isPortfolio
      ? "Évolution de la valeur du portefeuille"
      : `Évolution du cours de ${
          positions.find((p) => p.coinId === activeSubject)?.coinName ??
          activeSubject
        }`;

  const chartBox = (
    <figure className="relative m-0" aria-busy={isPortfolio && held.loading}>
      {/* The canvas says nothing to a screen reader: the caption describes it. */}
      <div
        ref={containerRef}
        className={variant === "compact" ? "h-[150px]" : "h-[264px]"}
        aria-hidden="true"
      />
      <figcaption className="sr-only">{chartLabel}</figcaption>
      {!isPortfolio && coinError && (
        <output className="absolute inset-0 m-0 grid place-items-center text-sm text-(--n-neutral-500)">
          Historique indisponible pour cette crypto.
        </output>
      )}
    </figure>
  );

  if (variant === "compact") return chartBox;

  return (
    <section
      className="n-panel flex flex-col gap-4 px-5 pt-4 pb-3.5"
      aria-labelledby="perf-title"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="perf-title" className="m-0 mr-auto text-base">
          Performance
        </h2>
        <fieldset className="n-seg min-w-0" aria-label="Courbe affichée">
          {[
            { id: "portfolio", label: "Portefeuille" },
            ...positions.map((p) => ({ id: p.coinId, label: p.coinName })),
          ].map((s) => (
            <button
              key={s.id}
              type="button"
              className="n-seg-btn lg:flex-none! whitespace-nowrap"
              aria-pressed={activeSubject === s.id}
              onClick={() => setSubject(s.id)}
            >
              {s.label}
            </button>
          ))}
        </fieldset>
        <fieldset className="n-seg min-w-0" aria-label="Période">
          {PERIODS.map((p) => (
            <button
              key={p.value}
              type="button"
              className="n-seg-btn lg:flex-none!"
              aria-pressed={period === p.value}
              aria-label={p.full}
              onClick={() => setPeriod(p.value)}
            >
              {p.label}
            </button>
          ))}
        </fieldset>
      </div>
      {chartBox}
      {isPortfolio && held.approximate && (
        <p className="m-0 -mt-2 text-xs text-(--n-neutral-500)">
          Courbe approximative : l’historique de prix de certaines cryptos n’a
          pas pu être chargé, leur dernier prix de trade est utilisé.
        </p>
      )}
    </section>
  );
}
