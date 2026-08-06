// ─────────────────────────────────────────────────────────────────────────────
// Retrieval provider seam.
//
// Default is "local": BM25 (see retrieval.ts) — no key, offline, deterministic.
// This is a genuinely good default for study material and needs zero setup.
//
// PLACEHOLDER for hosted vector search: implement `HostedEmbeddingRetriever`
// against an embeddings API (e.g. Voyage) + a vector store, and select it via
// EMBEDDING_PROVIDER=voyage. See SETUP.md → Embeddings. Both providers return
// the same ranked Chunk[], so callers (the chat route) don't change.
// ─────────────────────────────────────────────────────────────────────────────

import type { Chunk } from "./types";
import { retrieveTopK } from "./retrieval";

export interface Retriever {
  /** Return the top-k most relevant chunks for a query. */
  retrieve(chunks: Chunk[], query: string, k: number): Promise<Chunk[]>;
}

class LocalBm25Retriever implements Retriever {
  async retrieve(chunks: Chunk[], query: string, k: number): Promise<Chunk[]> {
    return retrieveTopK(chunks, query, k);
  }
}

/** PLACEHOLDER — requires an embeddings API key + vector store. */
class HostedEmbeddingRetriever implements Retriever {
  async retrieve(_chunks: Chunk[], _query: string, _k: number): Promise<Chunk[]> {
    throw new Error(
      "EMBEDDING_PROVIDER is set to a hosted provider, but HostedEmbeddingRetriever is a placeholder. " +
        "Implement it against your embeddings API (see SETUP.md → Embeddings), or set EMBEDDING_PROVIDER=local.",
    );
  }
}

export function getRetriever(): Retriever {
  const provider = process.env.EMBEDDING_PROVIDER || "local";
  if (provider === "local") return new LocalBm25Retriever();
  return new HostedEmbeddingRetriever();
}
