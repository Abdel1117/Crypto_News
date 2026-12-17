import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import GlobalError from "../../../app/global-error";

const { captureException } = vi.hoisted(() => ({ captureException: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureException }));

describe("Global error page", () => {
  it("reports the error to Sentry", () => {
    const error = new Error("layout crashed");
    render(<GlobalError error={error} />, { container: document.documentElement });
    expect(captureException).toHaveBeenCalledWith(error);
  });

  it("explains the error in French and offers to reload", () => {
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    render(<GlobalError error={new Error("x")} />, { container: document.documentElement });

    expect(screen.getByRole("heading", { level: 1, name: "Une erreur est survenue" })).toBeTruthy();
    expect(document.documentElement.getAttribute("lang")).toBe("fr");
    fireEvent.click(screen.getByRole("button", { name: "Recharger la page" }));
    expect(reload).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
