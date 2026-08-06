// ─────────────────────────────────────────────────────────────────────────────
// Decide how to feed material to the model: DIRECT (whole sources) vs CHUNKED
// (retrieved chunks), and build the chunk set for retrieval.
//
// Heuristic: if total material is small enough to fit comfortably, send it
// directly (best citation fidelity — native page_location for PDFs). Past a
// threshold, switch to retrieval: chunk everything (preserving page/timestamp
// metadata), retrieve top-k for the question, send only those.
//
// Server-only (uses PDF extraction).
// ─────────────────────────────────────────────────────────────────────────────

import type { Chunk, SourceDoc } from "./types";
import { chunkPdf, chunkTranscript } from "./chunk";
import { flattenTranscript } from "./transcript";
import { extractPdfPages } from "./pdf-extract";
import { getRetriever } from "./embeddings";

/** Rough character budget below which we send everything directly. */
const DIRECT_MODE_CHAR_BUDGET = 60_000;
/** How many chunks to retrieve in chunked mode. */
const TOP_K = 8;

export interface MaterialPlan {
  mode: "direct" | "chunked";
  /** Present in direct mode. */
  sources?: SourceDoc[];
  /** Present in chunked mode. */
  chunks?: Chunk[];
}

/** Approximate character size of a source's text content. */
function sourceCharSize(doc: SourceDoc): number {
  if (doc.kind === "video") return (doc.transcriptText ?? "").length;
  // For PDFs we don't have text here without extraction; approximate from
  // page count (assume ~2k chars/page). Direct mode still sends bytes anyway.
  return (doc.pageCount ?? 1) * 2000;
}

/** Build retrieval chunks from all sources (extracts PDF text as needed). */
export async function buildChunks(sources: SourceDoc[]): Promise<Chunk[]> {
  const all: Chunk[] = [];
  for (const doc of sources) {
    if (doc.kind === "video") {
      const segments = doc.segments ?? [];
      const flat = flattenTranscript(segments);
      all.push(...chunkTranscript(doc.id, doc.title, flat));
    } else if (doc.pdfBase64) {
      try {
        const bytes = Uint8Array.from(Buffer.from(doc.pdfBase64, "base64"));
        const { pages } = await extractPdfPages(bytes);
        all.push(...chunkPdf(doc.id, doc.title, pages));
      } catch {
        // If extraction fails, skip this source's chunks rather than aborting.
      }
    }
  }
  return all;
}

/**
 * Decide the plan for a question over the given sources. In chunked mode,
 * retrieves the top-k chunks for the question.
 */
export async function planMaterials(
  sources: SourceDoc[],
  question: string,
): Promise<MaterialPlan> {
  const totalChars = sources.reduce((s, d) => s + sourceCharSize(d), 0);

  if (totalChars <= DIRECT_MODE_CHAR_BUDGET) {
    return { mode: "direct", sources };
  }

  const chunks = await buildChunks(sources);
  if (chunks.length === 0) {
    // Extraction produced nothing (e.g. scanned PDFs) — fall back to direct.
    return { mode: "direct", sources };
  }
  const retriever = getRetriever();
  const top = await retriever.retrieve(chunks, question, TOP_K);
  return { mode: "chunked", chunks: top };
}

export { DIRECT_MODE_CHAR_BUDGET, TOP_K };
