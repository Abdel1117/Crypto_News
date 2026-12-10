import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("token=abc"),
}));

import StopSchedulesPage, { metadata } from "@/app/(public)/desabonnement/envois/page";
import { jsonResponse } from "../../lib/simulationProTestUtils";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Stop scheduled emails page", () => {
  it("pauses every scheduled email of the link's owner on click", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, { deactivated: 2 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<StopSchedulesPage />);

    expect(screen.getByText(/Tes alertes de prix ne changent pas/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Arrêter tous mes envois" }));

    expect(await screen.findByRole("heading", { name: "Envois arrêtés" })).toBeTruthy();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/price-schedules\/unsubscribe$/);
    expect(JSON.parse(String(init.body))).toEqual({ token: "abc" });
  });

  it("is kept out of search engines", () => {
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});
