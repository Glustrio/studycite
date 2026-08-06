import { describe, it, expect } from "vitest";
import { estimateCostUsd, makeUsageRecord } from "./usage";

describe("estimateCostUsd", () => {
  it("prices opus-5 at $5/$25 per MTok", () => {
    // 1M in + 1M out = $5 + $25 = $30
    expect(estimateCostUsd("claude-opus-5", 1_000_000, 1_000_000)).toBeCloseTo(
      30,
      6,
    );
  });

  it("prices a small request in sub-cent precision", () => {
    // 1000 in, 500 out on opus-5: 0.001*5 + 0.0005*25 = 0.005 + 0.0125 = 0.0175
    expect(estimateCostUsd("claude-opus-5", 1000, 500)).toBeCloseTo(0.0175, 6);
  });

  it("uses haiku pricing when specified", () => {
    expect(estimateCostUsd("claude-haiku-4-5", 1_000_000, 0)).toBeCloseTo(1, 6);
  });

  it("falls back to a default price for unknown models", () => {
    expect(estimateCostUsd("some-future-model", 1_000_000, 0)).toBeGreaterThan(
      0,
    );
  });
});

describe("makeUsageRecord", () => {
  it("bundles tokens and cost", () => {
    const r = makeUsageRecord("claude-opus-5", 1000, 500);
    expect(r.inputTokens).toBe(1000);
    expect(r.outputTokens).toBe(500);
    expect(r.estimatedCostUsd).toBeCloseTo(0.0175, 6);
  });
});
