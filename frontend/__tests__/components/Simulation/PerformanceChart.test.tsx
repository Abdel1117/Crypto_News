import React from "react";
import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const setDataMock = vi.fn();
const createPriceLineMock = vi.fn();
const addSeriesMock = vi.fn(() => ({
  setData: setDataMock,
  createPriceLine: createPriceLineMock,
}));
const chartMock = {
  addSeries: addSeriesMock,
  timeScale: () => ({ fitContent: vi.fn() }),
  resize: vi.fn(),
  remove: vi.fn(),
};

vi.mock("lightweight-charts", () => ({
  createChart: vi.fn(() => chartMock),
  AreaSeries: "AreaSeries",
  BaselineSeries: "BaselineSeries",
  LineStyle: { Dotted: 1, Dashed: 2 },
  CrosshairMode: { Magnet: 1 },
}));
vi.mock("../../../app/lib/hooks", () => ({
  useAppSelector: vi.fn(),
}));
vi.mock("../../../app/context/Curency/CurrencyContext", () => ({
  useCurrency: vi.fn(),
}));
vi.mock("../../../app/lib/api/crypto", () => ({
  callOhlc: vi.fn(),
}));
vi.mock("../../../app/context/Theme/ThemeContext", () => ({
  useTheme: () => ({ theme: "dark" }),
}));

globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

import { createChart } from "lightweight-charts";
import { useAppSelector } from "../../../app/lib/hooks";
import { useCurrency } from "../../../app/context/Curency/CurrencyContext";
import { callOhlc } from "../../../app/lib/api/crypto";
import PerformanceChart from "../../../app/components/Simulation/PerformanceChart";

const DAY = 86400;
const T0 = 1_700_000_000;
const NOW = T0 + 3 * DAY;
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

const coins = [
  {
    id: "btc",
    symbol: "btc",
    name: "Bitcoin",
    image: "/btc.png",
    price: 120,
    market_cap: 1,
    change_24h: 0,
  },
];

// Started at T0 with 1 000 €, bought 5 BTC @ 100 at T0 + 1 day.
const simulation = {
  balance: 500,
  initialBalance: 1000,
  realizedPnl: 0,
  holdings: [
    {
      coinId: "btc",
      coinName: "Bitcoin",
      coinSymbol: "btc",
      coinImage: "/btc.png",
      amount: 5,
      avgBuyPrice: 100,
    },
  ],
  trades: [
    {
      id: "1",
      coinId: "btc",
      coinName: "Bitcoin",
      coinSymbol: "btc",
      coinImage: "/btc.png",
      type: "buy",
      amount: 5,
      priceAtTrade: 100,
      total: 500,
      date: iso(T0 + DAY),
    },
  ],
  portfolioSnapshots: [{ date: iso(T0), value: 1000 }],
};

/** The last data given to the chart. */
const lastData = () => setDataMock.mock.calls.at(-1)?.[0];

describe("PerformanceChart", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW * 1000);
    vi.mocked(useCurrency).mockReturnValue({
      currency: "usd",
      setCurrency: vi.fn(),
    });
    vi.mocked(useAppSelector).mockImplementation((selector) =>
      // Only the slices the chart reads.
      selector({ simulation, exchangeRate: { usdPerEur: null } } as never),
    );
    // BTC was worth 150 at T0 + 2 days.
    vi.mocked(callOhlc).mockResolvedValue([[(T0 + 2 * DAY) * 1000, 1, 1, 1, 150]]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("rebuilds the portfolio value from the trades and the price history", async () => {
    render(<PerformanceChart coins={coins} />);

    expect(screen.getByRole("heading", { name: "Performance" })).toBeTruthy();
    expect(
      screen
        .getByRole("button", { name: "Portefeuille" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    // 3 days of simulation: the 1-week history has the finest candles.
    await waitFor(() => expect(callOhlc).toHaveBeenCalledWith("usd", "1w", "btc"));
    await waitFor(() =>
      expect(lastData()).toEqual([
        { time: T0, value: 1000 },
        { time: T0 + DAY, value: 1000 },
        // 500 cash + 5 BTC × 150: the gain shows even without a trade
        { time: T0 + 2 * DAY, value: 1250 },
        // live: 500 cash + 5 × 120
        { time: NOW, value: 1100 },
      ]),
    );
  });

  it("colors the curve around the starting capital", () => {
    render(<PerformanceChart coins={coins} />);

    expect(createChart).toHaveBeenCalled();
    expect(addSeriesMock).toHaveBeenCalledWith(
      "BaselineSeries",
      expect.objectContaining({ baseValue: { type: "price", price: 1000 } }),
    );
    expect(createPriceLineMock).toHaveBeenCalledWith(
      expect.objectContaining({ price: 1000, title: "Capital de départ" }),
    );
  });

  it("falls back to the trade prices and says so when a history can't load", async () => {
    vi.mocked(callOhlc).mockRejectedValue(new Error("down"));

    render(<PerformanceChart coins={coins} />);

    expect(await screen.findByText(/Courbe approximative/)).toBeTruthy();
    // The note and the data come from the same state update, but the chart
    // gets its data in an effect that can run a moment after the note shows.
    await waitFor(() =>
      expect(lastData()).toEqual([
        { time: T0, value: 1000 },
        { time: T0 + DAY, value: 1000 },
        { time: NOW, value: 1100 },
      ]),
    );
  });

  it("offers one curve per held coin and loads its price history", async () => {
    render(<PerformanceChart coins={coins} />);

    fireEvent.click(screen.getByRole("button", { name: "Bitcoin" }));
    fireEvent.click(screen.getByRole("button", { name: "1 mois" }));

    await waitFor(() =>
      expect(callOhlc).toHaveBeenCalledWith("usd", "1m", "btc"),
    );
    expect(addSeriesMock).toHaveBeenLastCalledWith("AreaSeries", expect.any(Object));
    await waitFor(() =>
      expect(setDataMock).toHaveBeenLastCalledWith([
        { time: T0 + 2 * DAY, value: 150 },
      ]),
    );
  });

  it("renders a bare chart in compact mode", () => {
    render(<PerformanceChart coins={coins} variant="compact" />);

    expect(screen.queryByRole("heading", { name: "Performance" })).toBeNull();
    expect(createChart).toHaveBeenCalled();
    expect(createPriceLineMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: "" }),
    );
  });
});
