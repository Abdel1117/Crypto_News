import { describe, expect, it } from "vitest";
import {
  MAX_INTEGER_DIGITS,
  maxAmountText,
  nextAmountText,
} from "@/app/components/Simulation/amountInput";

describe("nextAmountText", () => {
  it("accepts digits with one comma or dot", () => {
    expect(nextAmountText("", "12", 2)).toBe("12");
    expect(nextAmountText("12", "12,5", 2)).toBe("12,5");
    expect(nextAmountText("12", "12.5", 2)).toBe("12.5");
    expect(nextAmountText("", ",5", 2)).toBe(",5");
    expect(nextAmountText("12", "", 2)).toBe("");
  });

  it("keeps the current value when the edit isn't a number", () => {
    expect(nextAmountText("12", "12a", 2)).toBe("12");
    expect(nextAmountText("12,5", "12,5,", 2)).toBe("12,5");
    expect(nextAmountText("", "-5", 2)).toBe("");
    expect(nextAmountText("", "1e9", 2)).toBe("");
  });

  it(`stops at ${MAX_INTEGER_DIGITS} digits before the comma`, () => {
    const longest = "9".repeat(MAX_INTEGER_DIGITS);
    expect(nextAmountText("", longest, 2)).toBe(longest);
    expect(nextAmountText(longest, longest + "9", 2)).toBe(longest);
    expect(nextAmountText("", "99999999999999999999999999999999999999", 2)).toBe("");
  });

  it("stops at the allowed number of decimals", () => {
    expect(nextAmountText("1,25", "1,255", 2)).toBe("1,25");
    expect(nextAmountText("", "0,123456789012", 12)).toBe("0,123456789012");
    expect(nextAmountText("0,123456789012", "0,1234567890123", 12)).toBe("0,123456789012");
  });

  it("drops spaces, so a pasted French number fits", () => {
    expect(nextAmountText("", "1 234,56", 2)).toBe("1234,56");
    expect(nextAmountText("", "1 234,56", 2)).toBe("1234,56");
  });
});

describe("maxAmountText", () => {
  it("rounds down, so Max never exceeds what is available", () => {
    expect(maxAmountText(366.6666666666667, 12)).toBe("366,666666666666");
    expect(maxAmountText(7500, 2)).toBe("7500");
    expect(maxAmountText(0.04, 12)).toBe("0,04");
  });

  it("is always a value the field accepts", () => {
    for (const value of [1 / 3, 1100 / 7, 0.1111111111111111, 5e9, 1e-7]) {
      const text = maxAmountText(value, 12);
      expect(nextAmountText("", text, 12)).toBe(text);
    }
  });
});
