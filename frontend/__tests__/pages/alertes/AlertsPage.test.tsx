import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/app/components/AuthGuard/AuthGuard", () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/app/components/Alerts/AlertsPanel", () => ({
  default: () => <div>alerts panel</div>,
}));
vi.mock("@/app/components/PriceSchedules/SchedulesSection", () => ({
  default: () => <div>schedules section</div>,
}));

import AlertsPage from "@/app/(app)/alertes/page";

describe("Alerts page", () => {
  it("shows the price alerts, then the scheduled emails", () => {
    render(<AlertsPage />);
    const alerts = screen.getByText("alerts panel");
    const schedules = screen.getByText("schedules section");
    expect(alerts.compareDocumentPosition(schedules) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
