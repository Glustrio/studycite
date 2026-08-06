// ─────────────────────────────────────────────────────────────────────────────
// Parse Anthropic Messages API response content into StudyCite AnswerBlocks.
//
// When you enable citations on `document` content blocks, the response `content`
// is a list of text blocks, and each block that makes a grounded claim carries a
// `citations` array. Each citation has:
//   - cited_text, document_index, document_title
//   - a location object keyed by type:
//       page_location    -> start_page_number / end_page_number (1-indexed)
//       char_location     -> start_char_index / end_char_index
//       content_block_location (not used here)
//
// We map document_index back to the SourceDoc we sent (order is preserved), and
// for transcript (char) citations we resolve the char span to a timestamp using
// the source's flattened-transcript offsets.
//
// This module is pure and unit-tested against recorded API-shaped fixtures — it
// does NOT call the API. The live client (anthropic.ts) produces these blocks.
// ─────────────────────────────────────────────────────────────────────────────

import type {
  AnswerBlock,
  Citation,
  CitationLocation,
  SourceDoc,
} from "./types";
import { charSpanToTime, flattenTranscript } from "./transcript";

// The subset of the API citation shapes we handle. Kept loose (snake_case, as
// on the wire) so we can parse both full responses and streaming deltas.
export interface ApiPageLocation {
  type: "page_location";
  cited_text: string;
  document_index: number;
  document_title?: string | null;
  start_page_number: number;
  end_page_number: number;
}
export interface ApiCharLocation {
  type: "char_location";
  cited_text: string;
  document_index: number;
  document_title?: string | null;
  start_char_index: number;
  end_char_index: number;
}
export type ApiCitation = ApiPageLocation | ApiCharLocation;

export interface ApiTextBlock {
  type: "text";
  text: string;
  citations?: ApiCitation[] | null;
}

/**
 * Convert one API citation into our Citation, resolving the source by
 * document_index. `docsInOrder` MUST be the exact array (same order) that was
 * sent to the API as document blocks.
 */
export function resolveCitation(
  api: ApiCitation,
  docsInOrder: SourceDoc[],
): Citation | null {
  const source = docsInOrder[api.document_index];
  if (!source) return null; // out-of-range index — drop rather than mislink

  let location: CitationLocation;
  if (api.type === "page_location") {
    location = {
      type: "page",
      startPage: api.start_page_number,
      endPage: api.end_page_number,
    };
  } else {
    // char_location -> resolve to a timestamp via the transcript offsets.
    const segments = source.segments ?? [];
    const flat = flattenTranscript(segments);
    const { startTime, endTime } = charSpanToTime(
      flat,
      api.start_char_index,
      api.end_char_index,
    );
    location = {
      type: "char",
      startChar: api.start_char_index,
      endChar: api.end_char_index,
      startTime,
      endTime,
    };
  }

  return {
    sourceId: source.id,
    sourceTitle: source.title ?? api.document_title ?? "Untitled",
    sourceKind: source.kind,
    citedText: api.cited_text,
    location,
  };
}

/**
 * Convert the full list of API text blocks into AnswerBlocks. Blocks with no
 * citations come through with an empty `citations` array so the UI can flag
 * them as uncited.
 */
export function parseAnswer(
  blocks: ApiTextBlock[],
  docsInOrder: SourceDoc[],
): AnswerBlock[] {
  const out: AnswerBlock[] = [];
  for (const block of blocks) {
    if (block.type !== "text") continue;
    const citations = (block.citations ?? [])
      .map((c) => resolveCitation(c, docsInOrder))
      .filter((c): c is Citation => c !== null);
    out.push({ text: block.text, citations });
  }
  return out;
}

/**
 * Does this answer contain at least one uncited, non-whitespace text block?
 * The UI uses this to warn the student. (Short connective blocks like ", and "
 * are ignored via the minLength threshold.)
 */
export function hasUncitedClaims(blocks: AnswerBlock[], minLength = 40): boolean {
  return blocks.some(
    (b) => b.citations.length === 0 && b.text.trim().length >= minLength,
  );
}
