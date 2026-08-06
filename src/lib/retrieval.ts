// ─────────────────────────────────────────────────────────────────────────────
// Local retrieval over chunks using BM25 (Okapi BM25).
//
// Why BM25 and not embeddings by default: it needs no API key, runs offline,
// is deterministic (great for tests/evals), and is genuinely strong for
// keyword-heavy study material. The EmbeddingProvider interface (see
// providers/embeddings.ts) lets you swap in hosted vector search later without
// touching callers — retrieval returns the same ranked Chunk[] either way.
//
// Pure logic, unit-tested.
// ─────────────────────────────────────────────────────────────────────────────

import type { Chunk } from "./types";

const K1 = 1.5; // term-frequency saturation
const B = 0.75; // length normalization

/** Lowercase, strip punctuation, split on whitespace. */
export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((t) => t.length > 0);
}

interface IndexedChunk {
  chunk: Chunk;
  tokens: string[];
  length: number;
  /** term -> count within this chunk */
  tf: Map<string, number>;
}

export class Bm25Index {
  private docs: IndexedChunk[] = [];
  private df = new Map<string, number>(); // term -> # docs containing it
  private avgLen = 0;

  constructor(chunks: Chunk[] = []) {
    if (chunks.length) this.addAll(chunks);
  }

  addAll(chunks: Chunk[]): void {
    for (const chunk of chunks) {
      const tokens = tokenize(chunk.text);
      const tf = new Map<string, number>();
      for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
      for (const t of tf.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
      this.docs.push({ chunk, tokens, length: tokens.length, tf });
    }
    const total = this.docs.reduce((s, d) => s + d.length, 0);
    this.avgLen = this.docs.length ? total / this.docs.length : 0;
  }

  get size(): number {
    return this.docs.length;
  }

  /** Return the top-k chunks by BM25 score for the query. */
  search(query: string, k: number): Chunk[] {
    const scored = this.scoreAll(query);
    return scored
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, k)
      .map((s) => s.chunk);
  }

  /** Exposed for tests: score every doc against the query. */
  scoreAll(query: string): Array<{ chunk: Chunk; score: number }> {
    const qTerms = tokenize(query);
    const N = this.docs.length || 1;
    return this.docs.map((doc) => {
      let score = 0;
      for (const term of qTerms) {
        const f = doc.tf.get(term);
        if (!f) continue;
        const n = this.df.get(term) ?? 0;
        // BM25 idf with +0.5 smoothing; clamp to >= 0 so common terms can't
        // push scores negative.
        const idf = Math.max(0, Math.log(1 + (N - n + 0.5) / (n + 0.5)));
        const denom =
          f + K1 * (1 - B + (B * doc.length) / (this.avgLen || 1));
        score += idf * ((f * (K1 + 1)) / denom);
      }
      return { chunk: doc.chunk, score };
    });
  }
}

/**
 * Convenience: build an index and return the top-k chunks for a query.
 * If there are fewer chunks than k, returns them all (still ranked).
 */
export function retrieveTopK(
  chunks: Chunk[],
  query: string,
  k: number,
): Chunk[] {
  const index = new Bm25Index(chunks);
  const hits = index.search(query, k);
  // If BM25 found nothing (e.g. no term overlap), fall back to the first k
  // chunks so the model still gets *something* grounded to cite or reject.
  if (hits.length === 0) return chunks.slice(0, k);
  return hits;
}
