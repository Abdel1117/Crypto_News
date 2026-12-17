import React from "react";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import PolitiqueConfidentialitePage from "@/app/(public)/politique-de-confidentialite/page";

/** The text of the section whose heading is `title`. */
function section(title: string): string {
  const heading = screen.getByRole("heading", { name: title });
  return heading.closest("section")?.textContent ?? "";
}

describe("Privacy policy — error tracking", () => {
  it("says which error data is collected, without email or IP", () => {
    render(<PolitiqueConfidentialitePage />);
    const data = section("Données collectées et finalités");
    expect(data).toContain("Rapports d'erreurs techniques");
    expect(data).toContain("sans adresse e-mail ni adresse IP");
  });

  it("names Sentry among the recipients, with data kept in the EU", () => {
    render(<PolitiqueConfidentialitePage />);
    expect(section("Destinataires des données")).toMatch(/Sentry \(Functional Software, Inc\.\).*Union européenne/);
  });

  it("gives the legal basis and how long reports are kept", () => {
    render(<PolitiqueConfidentialitePage />);
    expect(section("Base légale des traitements")).toContain("suivi des erreurs");
    expect(section("Durée de conservation")).toContain("Rapports d'erreurs techniques : 30 jours");
  });

  it("says that error tracking sets no cookie or tracker", () => {
    render(<PolitiqueConfidentialitePage />);
    expect(section("Cookies et traceurs")).toContain("Le suivi des erreurs ne dépose ni cookie ni traceur");
  });
});
