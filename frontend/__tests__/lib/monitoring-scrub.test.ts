import { describe, expect, it } from "vitest";
import {
  scrubBreadcrumb,
  scrubEvent,
  stripQuery,
} from "@/app/lib/monitoring/scrub";

describe("stripQuery", () => {
  it("removes what follows ? or #", () => {
    expect(stripQuery("https://crypto-explorer.fr/desabonnement?token=abc#x")).toBe(
      "https://crypto-explorer.fr/desabonnement",
    );
    expect(stripQuery("https://crypto-explorer.fr/blog#top")).toBe("https://crypto-explorer.fr/blog");
  });

  it("keeps a relative URL relative", () => {
    expect(stripQuery("/blog?x=1")).toBe("/blog");
  });
});

describe("scrubEvent", () => {
  it("removes the token of an email link from the page URL", () => {
    const event = scrubEvent({
      request: { url: "https://crypto-explorer.fr/confirmer-email?token=secret", headers: {} },
    });
    expect(event.request?.url).toBe("https://crypto-explorer.fr/confirmer-email");
  });

  it("masks emails in exception values and messages", () => {
    const event = scrubEvent({
      message: "Échec pour anna@example.com",
      exception: {
        values: [
          { type: "Error", value: "Adresse refusée : ben@example.fr" },
          { type: "TypeError" },
        ],
      },
    });
    expect(event.message).toBe("Échec pour [email]");
    expect(event.exception?.values).toEqual([
      { type: "Error", value: "Adresse refusée : [email]" },
      { type: "TypeError" },
    ]);
  });

  it("filters the breadcrumbs it carries too", () => {
    const event = scrubEvent({
      breadcrumbs: [{ category: "navigation", data: { from: "/a?token=x", to: "/b" } }],
    });
    expect(event.breadcrumbs).toEqual([{ category: "navigation", data: { from: "/a", to: "/b" } }]);
  });

  // An error without a stack gets the page URL as its file name.
  it("removes the token from stack frame file names", () => {
    const event = scrubEvent({
      exception: {
        values: [
          {
            type: "Error",
            stacktrace: {
              frames: [
                {
                  filename: "https://crypto-explorer.fr/desabonnement?token=abc",
                  abs_path: "https://crypto-explorer.fr/desabonnement?token=abc#x",
                },
                { filename: "app:///_next/static/chunks/main.js" },
              ],
            },
          },
        ],
      },
    });
    expect(event.exception?.values?.[0].stacktrace?.frames).toEqual([
      {
        filename: "https://crypto-explorer.fr/desabonnement",
        abs_path: "https://crypto-explorer.fr/desabonnement",
      },
      { filename: "app:///_next/static/chunks/main.js" },
    ]);
  });

  it("leaves an event without personal data as it was", () => {
    const event = {
      request: { url: "https://crypto-explorer.fr/blog" },
      exception: { values: [{ type: "TypeError", value: "x is undefined" }] },
    };
    expect(scrubEvent(structuredClone(event))).toEqual(event);
  });
});

describe("scrubBreadcrumb", () => {
  it("removes queries from navigation and fetch breadcrumbs", () => {
    expect(
      scrubBreadcrumb({ category: "navigation", data: { from: "/desabonnement?token=a", to: "/?q=1" } }),
    ).toEqual({ category: "navigation", data: { from: "/desabonnement", to: "/" } });
    expect(
      scrubBreadcrumb({
        category: "fetch",
        data: { url: "/api/admin/users?query=carla@example.com", method: "GET", status_code: 500 },
      }),
    ).toEqual({ category: "fetch", data: { url: "/api/admin/users", method: "GET", status_code: 500 } });
  });

  it("masks emails in console breadcrumbs", () => {
    expect(
      scrubBreadcrumb({ category: "console", message: "Envoi à dora@example.com", data: { arguments: ["dora@example.com", 3] } }),
    ).toEqual({ category: "console", message: "Envoi à [email]", data: { arguments: ["[email]", 3] } });
  });

  // error.tsx logs the error: the console breadcrumb holds it as an object.
  it("masks emails inside objects logged to the console", () => {
    const crumb = scrubBreadcrumb({
      category: "console",
      data: {
        arguments: [
          { message: "Refus pour eve@example.com", stack: "Error: Refus pour eve@example.com\n    at f" },
          [{ detail: "liste: fred@example.com" }],
          null,
        ],
      },
    });
    expect(crumb?.data?.arguments).toEqual([
      { message: "Refus pour [email]", stack: "Error: Refus pour [email]\n    at f" },
      [{ detail: "liste: [email]" }],
      null,
    ]);
  });

  // Buttons and links are labelled with people's names: the account menu, the
  // team list, comment authors.
  it("removes labels and titles from click breadcrumbs", () => {
    expect(
      scrubBreadcrumb({
        category: "ui.click",
        message: 'header > button.n-btn[aria-label="Menu du compte (Jean Dupont)"] > img[alt="Jean Dupont"][title="Profil"]',
      })?.message,
    ).toBe("header > button.n-btn[aria-label] > img[alt][title]");
  });

  it("leaves other breadcrumbs alone", () => {
    const crumb = { category: "ui.click", message: "button.n-btn" };
    expect(scrubBreadcrumb({ ...crumb })).toEqual(crumb);
  });
});

describe("performance", () => {
  // A long error message must not make the pattern backtrack over it.
  it("scrubs a long message without an email quickly", () => {
    const message = "a".repeat(40_000);
    const start = performance.now();
    expect(scrubEvent({ message }).message).toBe(message);
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it("still masks long but valid addresses", () => {
    const local = "x".repeat(64);
    expect(scrubEvent({ message: `pour ${local}@sous.domaine.example.fr` }).message).toBe("pour [email]");
  });
});
