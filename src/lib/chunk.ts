// ─────────────────────────────────────────────────────────────────────────────
// Chunking with metadata preservation.
//
// For retrieval over large material, each source is split into overlapping
// chunks. The invariant that makes citations still work: EVERY chunk carries
// the location metadata (page range for PDFs, char span + timestamps for
// videos) of the region it came from. When retrieval later selects a chunk and
// we send it to the model, a citation into that chunk can be mapped back to the
// original page/timestamp.
//
// Pure logic, unit-tested. No I/O.
// ─────────────────────────────────────────────────────────────────────────────

import type { Chunk } from "./types";
import { charSpanToTime, type FlattenedTranscript } from "./transcript";

export interface ChunkOptions {
  /** Target chunk size in characters. */
  size: number;
  /** Overlap between consecutive chunks, in characters. */
  overlap: number;
}

export const DEFAULT_CHUNK_OPTIONS: ChunkOptions = { size: 1200, overlap: 200 };

/** Page-tagged text, as extracted from a PDF (one entry per page). */
export interface PdfPageText {
  /** 1-indexed page number. */
  page: number;
  text: string;
}

/**
 * Chunk a PDF's per-page text. Chunks never span pages here (keeps the page
 * citation exact and simple); within a page we window by character size.
 */
export function chunkPdf(
  sourceId: string,
  sourceTitle: string,
  pages: PdfPageText[],
  opts: ChunkOptions = DEFAULT_CHUNK_OPTIONS,
): Chunk[] {
  const chunks: Chunk[] = [];
  for (const { page, text } of pages) {
    for (const piece of windowText(text, opts)) {
      if (piece.trim().length === 0) continue;
      chunks.push({
        sourceId,
        sourceTitle,
        sourceKind: "pdf",
        text: piece,
        location: { type: "page", startPage: page, endPage: page },
      });
    }
  }
  return chunks;
}

/**
 * Chunk a flattened transcript. Each chunk records the char span it covers and
 * the resolved start/end timestamps for that span.
 */
export function chunkTranscript(
  sourceId: string,
  sourceTitle: string,
  flat: FlattenedTranscript,
  opts: ChunkOptions = DEFAULT_CHUNK_OPTIONS,
): Chunk[] {
  const chunks: Chunk[] = [];
  const { size, overlap } = normalizeOpts(opts);
  const text = flat.text;
  const step = Math.max(1, size - overlap);

  for (let start = 0; start < text.length; start += step) {
    const end = Math.min(text.length, start + size);
    const piece = text.slice(start, end);
    if (piece.trim().length === 0) {
      if (end >= text.length) break;
      continue;
    }
    const { startTime, endTime } = charSpanToTime(flat, start, end);
    chunks.push({
      sourceId,
      sourceTitle,
      sourceKind: "video",
      text: piece,
      location: {
        type: "char",
        startChar: start,
        endChar: end,
        startTime,
        endTime,
      },
    });
    if (end >= text.length) break;
  }
  return chunks;
}

/** Slide a fixed-size window with overlap across a string. */
function windowText(text: string, opts: ChunkOptions): string[] {
  const { size, overlap } = normalizeOpts(opts);
  if (text.length <= size) return [text];
  const step = Math.max(1, size - overlap);
  const out: string[] = [];
  for (let start = 0; start < text.length; start += step) {
    const end = Math.min(text.length, start + size);
    out.push(text.slice(start, end));
    if (end >= text.length) break;
  }
  return out;
}

function normalizeOpts(opts: ChunkOptions): ChunkOptions {
  const size = Math.max(1, Math.floor(opts.size));
  // Overlap must be strictly less than size or the window never advances.
  const overlap = Math.max(0, Math.min(Math.floor(opts.overlap), size - 1));
  return { size, overlap };
}
