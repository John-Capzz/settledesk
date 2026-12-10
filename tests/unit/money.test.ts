import { describe, expect, it } from "vitest";
import { formatAmount, toBaseUnits } from "@/lib/money";

describe("money (exact base units)", () => {
  it("converts human amounts with 6 decimals", () => {
    expect(toBaseUnits("2500")).toBe(2_500_000_000n);
    expect(toBaseUnits("2,500.5")).toBe(2_500_500_000n);
    expect(toBaseUnits("0.000001")).toBe(1n);
  });
  it("rejects invalid or over-precise amounts", () => {
    expect(() => toBaseUnits("1.0000001")).toThrow();
    expect(() => toBaseUnits("-1")).toThrow();
    expect(() => toBaseUnits("1e6")).toThrow();
    expect(() => toBaseUnits("")).toThrow();
  });
  it("formats without floating point", () => {
    expect(formatAmount(2_500_000_000n)).toBe("2,500.00");
    expect(formatAmount(1n)).toBe("0.000001");
    expect(formatAmount("9007199254740993000000")).toBe("9,007,199,254,740,993.00"); // > 2^53
  });
});
