// ─────────────────────────────────────────────────────────────────────────────
// Build citation-enabled `document` content blocks for the Messages API, and
// carry the knowledge of how to resolve a returned citation back to an exact
// source location.
//
// Two modes:
//   • Direct  — send whole sources. PDFs go as base64 (page_location citations
//               map straight to page numbers); videos go as their flattened
//               transcript text (char_location citations map to timestamps).
//   • Chunked — for large material, send only retrieved chunks as text docs.
//               A citation's char offsets are relative to the *chunk*, so we
//               ignore them and resolve to the chunk's stored original location
//               (page range or timestamp). cited_text is still exact.
//
// The document ORDER is significant: a citation's `document_index` indexes into
// the array returned here. `SentDocument.resolve` turns an API citation into our
// Citation. Pure + unit-tested; no API calls.
// ─────────────────────────────────────────────────────────────────────────────

import type { Chunk, Citation, SourceDoc } from "./types";
import type { ApiCitation } from "./citations";
import { charSpanToTime, flattenTranscript } from "./transcript";

/** A content block plus a resolver keyed to its position in the request. */
export interface SentDocument {
  /** The `document` content block to include in the message. */
  block: DocumentBlockParam;
  /** Turn a citation that points at this document into our Citation. */
  resolve: (api: ApiCitation) => Citation;
}

// Minimal shape of the API's document content block (base64 PDF or text).
export type DocumentBlockParam = {
  type: "document";
  source:
    | { type: "base64"; media_type: "application/pdf"; data: string }
    | { type: "text"; media_type: "text/plain"; data: string };
  title?: string;
  citations: { enabled: true };
};

/** Build one SentDocument for a whole PDF source. */
function pdfDocument(doc: SourceDoc): SentDocument {
  return {
    block: {
      type: "document",
      source: {
        type: "base64",
        media_type: "application/pdf",
        data: doc.pdfBase64 ?? "",
      },
      title: doc.title,
      citations: { enabled: true },
    },
    resolve: (api) => {
      // PDFs should yield page_location; if a char_location sneaks in, keep the
      // cited text but mark page 1 rather than throwing.
      if (api.type === "page_location") {
        return {
          sourceId: doc.id,
          sourceTitle: doc.title,
          sourceKind: "pdf",
          citedText: api.cited_text,
          location: {
            type: "page",
            startPage: api.start_page_number,
            endPage: api.end_page_number,
          },
        };
      }
      return {
        sourceId: doc.id,
        sourceTitle: doc.title,
        sourceKind: "pdf",
        citedText: api.cited_text,
        location: { type: "page", startPage: 1, endPage: 1 },
      };
    },
  };
}

/** Build one SentDocument for a whole video transcript. */
function transcriptDocument(doc: SourceDoc): SentDocument {
  const segments = doc.segments ?? [];
  const flat = flattenTranscript(segments);
  const text = doc.transcriptText ?? flat.text;
  return {
    block: {
      type: "document",
      source: { type: "text", media_type: "text/plain", data: text },
      title: doc.title,
      citations: { enabled: true },
    },
    resolve: (api) => {
      if (api.type === "char_location") {
        const { startTime, endTime } = charSpanToTime(
          flat,
          api.start_char_index,
          api.end_char_index,
        );
        return {
          sourceId: doc.id,
          sourceTitle: doc.title,
          sourceKind: "video",
          citedText: api.cited_text,
          location: {
            type: "char",
            startChar: api.start_char_index,
            endChar: api.end_char_index,
            startTime,
            endTime,
          },
        };
      }
      // Unexpected page citation on a transcript — resolve to t=0.
      return {
        sourceId: doc.id,
        sourceTitle: doc.title,
        sourceKind: "video",
        citedText: api.cited_text,
        location: { type: "char", startChar: 0, endChar: 0, startTime: 0, endTime: 0 },
      };
    },
  };
}

/**
 * Direct mode: one document per source. PDFs as base64, videos as transcript
 * text. Returns docs in a stable order (input order).
 */
export function buildDirectDocuments(docs: SourceDoc[]): SentDocument[] {
  return docs.map((doc) =>
    doc.kind === "pdf" ? pdfDocument(doc) : transcriptDocument(doc),
  );
}

/**
 * Chunked mode: one text document per retrieved chunk. The citation resolves to
 * the chunk's ORIGINAL location (page or timestamp), not the offset within the
 * chunk — so citations still point at the real spot in the source.
 */
export function buildChunkDocuments(chunks: Chunk[]): SentDocument[] {
  return chunks.map((chunk) => {
    const title = chunkTitle(chunk);
    return {
      block: {
        type: "document",
        source: { type: "text", media_type: "text/plain", data: chunk.text },
        title,
        citations: { enabled: true },
      },
      resolve: (api) => ({
        sourceId: chunk.sourceId,
        sourceTitle: chunk.sourceTitle,
        sourceKind: chunk.sourceKind,
        citedText: api.cited_text,
        // Ignore the chunk-relative offsets; use the chunk's true location.
        location: chunk.location,
      }),
    };
  });
}

/** Human-readable title so the model (and logs) know where a chunk came from. */
export function chunkTitle(chunk: Chunk): string {
  if (chunk.location.type === "page") {
    return `${chunk.sourceTitle} — p.${chunk.location.startPage}`;
  }
  return `${chunk.sourceTitle} — transcript`;
}

/** Resolve a citation via the ordered SentDocument list (document_index). */
export function resolveWithSentDocs(
  api: ApiCitation,
  sent: SentDocument[],
): Citation | null {
  const doc = sent[api.document_index];
  if (!doc) return null;
  return doc.resolve(api);
}
