// ─────────────────────────────────────────────────────────────────────────────
// Observability: per-request token usage → estimated USD cost.
//
// Prices are a static table (USD per 1M tokens). They are approximate and can
// drift; the goal is a useful running estimate for cost-awareness, logged on
// every model call. Update PRICES if Anthropic pricing changes.
// ─────────────────────────────────────────────────────────────────────────────

import type { UsageRecord } from "./types";

interface Price {
  inputPerMTok: number;
  outputPerMTok: number;
}

// Approximate first-party API list prices (USD / 1M tokens).
const PRICES: Record<string, Price> = {
  "claude-opus-5": { inputPerMTok: 5, outputPerMTok: 25 },
  "claude-opus-4-8": { inputPerMTok: 5, outputPerMTok: 25 },
  "claude-sonnet-5": { inputPerMTok: 3, outputPerMTok: 15 },
  "claude-haiku-4-5": { inputPerMTok: 1, outputPerMTok: 5 },
};

const FALLBACK_PRICE: Price = { inputPerMTok: 5, outputPerMTok: 25 };

export function estimateCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number,
): number {
  const p = PRICES[model] ?? FALLBACK_PRICE;
  const cost =
    (inputTokens / 1_000_000) * p.inputPerMTok +
    (outputTokens / 1_000_000) * p.outputPerMTok;
  // Round to 6 dp — sub-cent precision matters for small requests.
  return Math.round(cost * 1e6) / 1e6;
}

export function makeUsageRecord(
  model: string,
  inputTokens: number,
  outputTokens: number,
): UsageRecord {
  return {
    model,
    inputTokens,
    outputTokens,
    estimatedCostUsd: estimateCostUsd(model, inputTokens, outputTokens),
  };
}

/** In-memory running total for the current server process. */
class UsageTracker {
  private records: UsageRecord[] = [];

  record(r: UsageRecord): void {
    this.records.push(r);
    // Structured log line — greppable in server output.
    console.log(
      `[usage] model=${r.model} in=${r.inputTokens} out=${r.outputTokens} ` +
        `cost=$${r.estimatedCostUsd.toFixed(6)} ` +
        `session_total=$${this.totalCostUsd().toFixed(6)}`,
    );
  }

  totalCostUsd(): number {
    return this.records.reduce((s, r) => s + r.estimatedCostUsd, 0);
  }

  totalTokens(): { input: number; output: number } {
    return this.records.reduce(
      (acc, r) => ({
        input: acc.input + r.inputTokens,
        output: acc.output + r.outputTokens,
      }),
      { input: 0, output: 0 },
    );
  }

  snapshot(): { count: number; totalCostUsd: number } {
    return { count: this.records.length, totalCostUsd: this.totalCostUsd() };
  }
}

export const usageTracker = new UsageTracker();
