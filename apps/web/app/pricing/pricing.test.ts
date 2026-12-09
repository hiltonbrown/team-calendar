import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PricingExperience } from "./components/pricing-experience";
import { getCurrencyPricingState } from "./constants";

vi.mock("server-only", () => ({}));

const renderMode = (mode: "early_access" | "paid") =>
  renderToStaticMarkup(React.createElement(PricingExperience, { mode }));

describe("pricing experience", () => {
  it("renders one coherent closed early-access decision", () => {
    const html = renderMode("early_access");
    expect(html).toContain("closed, guided cohort");
    expect(html).toContain("Enquire about early access");
    expect(html.match(/marketing-btn--primary/gu)).toHaveLength(1);
    expect(html).not.toContain("$9");
    expect(html).not.toContain("Compare Australian plans");
    expect(html).not.toContain("Get started");
  });

  it("renders the exact paid AUD plan contract", () => {
    const html = renderMode("paid");
    for (const value of [
      "Starter",
      "$9",
      "Up to 9 staff",
      "Core Feed",
      "Basic Analytics",
      "Standard Support",
      "Premium",
      "$19",
      "Up to 50 staff",
      "Team and location feeds",
      "Advanced Analytics",
      "Priority support",
      "Enterprise",
      "Multiple Xero connections",
      "Coming soon",
    ]) {
      expect(html).toContain(value);
    }
    expect(html).not.toContain("$49");
    expect(html).not.toContain("Up to 10");
    expect(html).not.toContain("2 Xero");
    expect(html).toContain("Contact Us");
    expect(html).not.toContain("Not advertised");
    expect(html).toContain("Team Calendar");
    expect(html).not.toContain("Team Calendar Engine");
    expect(html).toContain("Xero Payroll");
    expect(html).toContain("Up to 5");
    expect(html).toContain("Starter includes one Xero Payroll connection");
    expect(html).toContain("Premium includes up to five");
    expect(html).toContain("Enterprise includes unlimited connections");
    expect(html).not.toContain("Xero Payroll AU");
    expect(html.match(/Get started/gu)).toHaveLength(2);
  });

  it("provides accessible comparison and native FAQ semantics", () => {
    const html = renderMode("paid");
    expect(html).toContain("<caption>");
    expect(html).toContain('scope="col"');
    expect(html).toContain('scope="row"');
    expect(html).toContain("<details");
    expect(html).toContain("<summary");
    expect(html).not.toContain("aria-expanded");
  });

  it("provides active country pricing for Australia, New Zealand and United Kingdom", () => {
    expect(getCurrencyPricingState("AUD")).toMatchObject({
      available: true,
      country: { premiumPrice: "$19", starterPrice: "$9" },
      currency: "AUD",
    });
    expect(getCurrencyPricingState("NZD")).toMatchObject({
      available: true,
      country: { premiumPrice: "$21", starterPrice: "$10" },
      currency: "NZD",
    });
    expect(getCurrencyPricingState("GBP")).toMatchObject({
      available: true,
      country: { premiumPrice: "£11", starterPrice: "£5" },
      currency: "GBP",
    });
  });

  it("keeps the route static and isolates the client boundary", () => {
    const directory = resolve(import.meta.dirname);
    const page = readFileSync(resolve(directory, "page.tsx"), "utf8");
    const components = resolve(directory, "components");
    const files = [
      "pricing-experience.tsx",
      "pricing-plans.tsx",
      "pricing-comparison.tsx",
      "pricing-faq.tsx",
      "pricing-currency-selector.tsx",
    ];
    expect(page).not.toContain("force-dynamic");
    expect(
      files.filter((file) =>
        readFileSync(resolve(components, file), "utf8").includes('"use client"')
      )
    ).toEqual(["pricing-currency-selector.tsx"]);
  });
});
