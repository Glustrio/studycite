// ─────────────────────────────────────────────────────────────────────────────
// Core domain types for StudyCite.
//
// A "source" is an uploaded PDF or a lecture video (represented by its
// timestamped transcript). Every answer the app produces must ground each claim
// in a Citation that points back to an exact location in one of these sources.
// ─────────────────────────────────────────────────────────────────────────────

export type SourceKind = "pdf" | "video";

/** A transcript segment with a start/end time, as produced by transcription. */
export interface TranscriptSegment {
  /** Start time in seconds. */
  start: number;
  /** End time in seconds. */
  end: number;
  text: string;
}

/**
 * A source document known to the app. For PDFs we keep the raw bytes (base64)
 * so we can send them to the model with citations enabled and render them with
 * PDF.js. For videos we keep the transcript; the flattened `text` is what we
 * send to the model, and `segments` lets us map a character offset back to a
 * timestamp.
 */
export interface SourceDoc {
  id: string;
  kind: SourceKind;
  /** Human-readable title shown in the UI (usually the filename). */
  title: string;
  /** For PDFs: number of pages (best-effort). */
  pageCount?: number;
  /** For PDFs: base64-encoded file bytes. */
  pdfBase64?: string;
  /** For videos: the URL the player loads (object URL in dev). */
  videoUrl?: string;
  /** For videos: ordered transcript segments. */
  segments?: TranscriptSegment[];
  /**
   * For videos: the flattened transcript text sent to the model. Character
   * offsets in a `char_location` citation index into THIS string.
   */
  transcriptText?: string;
}

/**
 * A location within a source. Discriminated on `type` so the frontend can
 * decide whether to open a PDF page or seek a video.
 */
export type CitationLocation =
  | {
      type: "page";
      /** 1-indexed, inclusive. */
      startPage: number;
      endPage: number;
    }
  | {
      type: "char";
      /** Character offsets into SourceDoc.transcriptText, [start, end). */
      startChar: number;
      endChar: number;
      /** Resolved timestamps (seconds) — derived from the segments. */
      startTime: number;
      endTime: number;
    };

/** A single citation attached to a span of answer text. */
export interface Citation {
  sourceId: string;
  sourceTitle: string;
  sourceKind: SourceKind;
  /** The exact text quoted from the source. */
  citedText: string;
  location: CitationLocation;
}

/**
 * One block of an answer. `citations` is non-empty for grounded claims; an
 * empty array means the block is uncited (the UI flags these). This is the
 * shape the frontend renders.
 */
export interface AnswerBlock {
  text: string;
  citations: Citation[];
}

/** Token usage + cost for one model request, for observability. */
export interface UsageRecord {
  model: string;
  inputTokens: number;
  outputTokens: number;
  /** USD, estimated from a static price table. */
  estimatedCostUsd: number;
}

/** A chunk of a source used for retrieval, preserving its location metadata. */
export interface Chunk {
  sourceId: string;
  sourceTitle: string;
  sourceKind: SourceKind;
  text: string;
  /**
   * Location this chunk came from, so citations resolve to the original spot
   * even after retrieval narrows the material.
   */
  location: CitationLocation;
}

/** A generated flashcard, grounded in a source location. */
export interface Flashcard {
  front: string;
  back: string;
  citation: Citation;
}
