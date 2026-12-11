import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";

vi.mock("@/app/lib/api/crypto", () => ({
  searchSymbols: vi.fn(),
  fetchMarketCoin: vi.fn(),
}));
vi.mock("@/app/context/Curency/CurrencyContext", () => ({
  useCurrency: () => ({ currency: "eur", setCurrency: vi.fn() }),
}));

import { fetchMarketCoin, searchSymbols } from "@/app/lib/api/crypto";
import SchedulesSection from "@/app/components/PriceSchedules/SchedulesSection";
import type { PriceSchedule, SchedulesOverview } from "@/app/lib/api/priceSchedules";
import { jsonResponse, makeProStore } from "../../lib/simulationProTestUtils";

const BITCOIN = { id: "bitcoin", symbol: "btc", name: "Bitcoin", image: "" };

function makeSchedule(overrides: Partial<PriceSchedule> = {}): PriceSchedule {
  return {
    id: 1,
    coin_id: "bitcoin",
    symbol: "BTC",
    name: "Bitcoin",
    image: "",
    currency: "eur",
    frequency: "daily",
    weekday: null,
    hour: 10,
    minute: 0,
    timezone: "Europe/Paris",
    is_active: true,
    created_at: "2026-12-10T08:00:00Z",
    next_send_at: "2026-12-11T09:00:00Z",
    last_sent_at: null,
    last_sent_price: null,
    ...overrides,
  };
}

function makeOverview(overrides: Partial<SchedulesOverview> = {}): SchedulesOverview {
  return {
    items: [],
    email: "t@example.com",
    email_verified: true,
    schedules_available: true,
    max_schedules: 3,
    ...overrides,
  };
}

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;

/** Answers the overview, and lets a test answer anything else. */
function stubApi(overview: SchedulesOverview, handler?: Handler) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (method === "GET" && String(url).endsWith("/price-schedules")) {
      return jsonResponse(200, overview);
    }
    if (handler) return handler(String(url), init);
    throw new Error(`Unexpected call: ${method} ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function callsTo(fetchMock: ReturnType<typeof stubApi>, method: string) {
  return fetchMock.mock.calls.filter(([, init]) => init?.method === method);
}

function renderSection() {
  render(
    <Provider store={makeProStore()}>
      <SchedulesSection />
    </Provider>,
  );
}

async function chooseBitcoin() {
  fireEvent.change(await screen.findByRole("searchbox", { name: "Crypto" }), {
    target: { value: "btc" },
  });
  fireEvent.click(await screen.findByRole("button", { name: /Bitcoin/ }));
}

const submitButton = () =>
  screen.getByRole("button", { name: /Programmer l’envoi|Programmation/ }) as HTMLButtonElement;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchMarketCoin).mockResolvedValue({ price: 60000 });
  vi.mocked(searchSymbols).mockResolvedValue([BITCOIN]);
  vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
    timeZone: "Europe/Paris",
  } as Intl.ResolvedDateTimeFormatOptions);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("SchedulesSection — list", () => {
  it("describes each schedule, its next email and its time zone", async () => {
    stubApi(makeOverview({ items: [makeSchedule()] }));
    renderSection();

    expect(await screen.findByText("Chaque jour à 10:00 · en euros")).toBeTruthy();
    expect(screen.getByText(/Prochain envoi : ven\.\s11\sdéc\.,\s10:00/)).toBeTruthy();
    expect(screen.getByText("Europe/Paris")).toBeTruthy();
    expect(screen.getByText("1 / 3")).toBeTruthy();
  });

  it("gives an example when there is none yet", async () => {
    stubApi(makeOverview());
    renderSection();
    expect(await screen.findByText(/Aucun envoi programmé/)).toBeTruthy();
  });

  it("shows a paused schedule as paused", async () => {
    stubApi(makeOverview({ items: [makeSchedule({ is_active: false })] }));
    renderSection();
    expect(await screen.findByText("En pause")).toBeTruthy();
    expect(screen.queryByText(/Prochain envoi/)).toBeNull();
  });
});

describe("SchedulesSection — creating", () => {
  it("creates a daily schedule in the browser's time zone and lists it", async () => {
    const fetchMock = stubApi(makeOverview(), () => jsonResponse(201, makeSchedule()));
    renderSection();
    expect(await screen.findByText("Heure de Europe/Paris")).toBeTruthy();
    await chooseBitcoin();

    fireEvent.click(submitButton());

    expect(await screen.findByText("Chaque jour à 10:00 · en euros")).toBeTruthy();
    const [url, init] = callsTo(fetchMock, "POST")[0];
    expect(String(url)).toMatch(/\/price-schedules$/);
    expect(JSON.parse(String(init?.body))).toEqual({
      coin_id: "bitcoin",
      currency: "eur",
      frequency: "daily",
      weekday: null,
      hour: 10,
      minute: 0,
      timezone: "Europe/Paris",
    });
  });

  it("asks for the day of a weekly schedule, Monday by default", async () => {
    const fetchMock = stubApi(makeOverview(), () =>
      jsonResponse(201, makeSchedule({ frequency: "weekly", weekday: 0 })),
    );
    renderSection();
    await chooseBitcoin();
    expect(screen.queryByLabelText("Jour de l’envoi")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Chaque semaine" }));
    fireEvent.change(screen.getByLabelText("Heure"), { target: { value: "08:30" } });
    fireEvent.click(submitButton());

    await screen.findByText(/Chaque lundi à 10:00/);
    const body = JSON.parse(String(callsTo(fetchMock, "POST")[0][1]?.body));
    expect(body).toMatchObject({ frequency: "weekly", weekday: 0, hour: 8, minute: 30 });
  });

  it("sends the chosen day", async () => {
    const fetchMock = stubApi(makeOverview(), () =>
      jsonResponse(201, makeSchedule({ frequency: "weekly", weekday: 4 })),
    );
    renderSection();
    await chooseBitcoin();

    fireEvent.click(screen.getByRole("button", { name: "Chaque semaine" }));
    fireEvent.change(screen.getByLabelText("Jour de l’envoi"), { target: { value: "4" } });
    fireEvent.click(submitButton());

    await screen.findByText(/Chaque vendredi/);
    expect(JSON.parse(String(callsTo(fetchMock, "POST")[0][1]?.body)).weekday).toBe(4);
  });

  it("needs a time", async () => {
    stubApi(makeOverview());
    renderSection();
    await chooseBitcoin();

    fireEvent.change(screen.getByLabelText("Heure"), { target: { value: "" } });

    expect(submitButton().disabled).toBe(true);
    expect(screen.getByText("Choisissez une heure.")).toBeTruthy();
  });

  it("says when the limit is reached", async () => {
    const items = [makeSchedule({ id: 1 }), makeSchedule({ id: 2, hour: 11 }), makeSchedule({ id: 3, hour: 12 })];
    stubApi(makeOverview({ items }));
    renderSection();
    await chooseBitcoin();

    expect(submitButton().disabled).toBe(true);
    expect(screen.getByText(/Limite de 3 envois programmés atteinte/)).toBeTruthy();
  });

  it("shows the server's refusal", async () => {
    stubApi(makeOverview(), () => jsonResponse(409, { detail: "Vous avez déjà programmé cet envoi." }));
    renderSection();
    await chooseBitcoin();

    fireEvent.click(submitButton());

    expect((await screen.findByRole("alert")).textContent).toBe("Vous avez déjà programmé cet envoi.");
  });
});

describe("SchedulesSection — account and service", () => {
  it("asks to confirm the address first, and keeps the list", async () => {
    stubApi(makeOverview({ email_verified: false, items: [makeSchedule()] }));
    renderSection();
    expect(await screen.findByText(/Confirmez d’abord votre adresse e-mail/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Programmer l’envoi/ })).toBeNull();
    expect(screen.getByText("Chaque jour à 10:00 · en euros")).toBeTruthy();
  });

  it("says when the service is unavailable", async () => {
    stubApi(makeOverview({ schedules_available: false }));
    renderSection();
    expect(await screen.findByText(/Les envois programmés ne sont pas disponibles/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Programmer l’envoi/ })).toBeNull();
  });
});

describe("SchedulesSection — managing", () => {
  it("pauses a schedule", async () => {
    const fetchMock = stubApi(makeOverview({ items: [makeSchedule()] }), () =>
      jsonResponse(200, makeSchedule({ is_active: false })),
    );
    renderSection();

    fireEvent.click(await screen.findByRole("button", { name: "Mettre en pause l’envoi BTC chaque jour à 10:00" }));

    expect(await screen.findByText("En pause")).toBeTruthy();
    const [url, init] = callsTo(fetchMock, "PATCH")[0];
    expect(String(url)).toMatch(/\/price-schedules\/1$/);
    expect(JSON.parse(String(init?.body))).toEqual({ is_active: false });
  });

  it("resumes a paused schedule", async () => {
    stubApi(makeOverview({ items: [makeSchedule({ is_active: false })] }), () =>
      jsonResponse(200, makeSchedule()),
    );
    renderSection();

    fireEvent.click(await screen.findByRole("button", { name: /Réactiver l’envoi BTC/ }));

    expect(await screen.findByText(/Prochain envoi/)).toBeTruthy();
  });

  it("deletes a schedule", async () => {
    const fetchMock = stubApi(makeOverview({ items: [makeSchedule()] }), () => jsonResponse(204, null));
    renderSection();

    fireEvent.click(await screen.findByRole("button", { name: "Supprimer l’envoi BTC chaque jour à 10:00" }));

    await waitFor(() => expect(screen.queryByText("Chaque jour à 10:00 · en euros")).toBeNull());
    expect(callsTo(fetchMock, "DELETE")).toHaveLength(1);
  });

  it("shows a refusal above the list", async () => {
    stubApi(makeOverview({ items: [makeSchedule({ is_active: false })] }), () =>
      jsonResponse(403, { detail: "Confirmez votre adresse e-mail pour programmer un envoi." }),
    );
    renderSection();

    fireEvent.click(await screen.findByRole("button", { name: /Réactiver/ }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Confirmez votre adresse e-mail pour programmer un envoi.",
    );
  });
});
