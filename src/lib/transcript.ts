// ─────────────────────────────────────────────────────────────────────────────
// Transcript flattening + char-offset → timestamp mapping.
//
// The Anthropic citations API cites TEXT documents by character offset
// (`char_location`). A lecture video, once transcribed, is a list of
// timestamped segments. To make it citable we:
//   1. Flatten the segments into one string (joining with a separator), and
//   2. Record where each segment starts/ends in that string.
// Then a citation's [startChar, endChar) can be mapped back to the timestamp(s)
// of whichever segment(s) it overlaps — which is what turns a citation into a
// "jump to 12:34" link.
//
// Pure functions only. No I/O, no API calls — this is unit-tested directly.
// ─────────────────────────────────────────────────────────────────────────────

import type { TranscriptSegment } from "./types";

/** Separator inserted between segments when flattening. Newline reads naturally
 * and gives each segment a deterministic 1-char gap so offsets never collide. */
export const SEGMENT_SEPARATOR = "\n";

export interface FlattenedTranscript {
  /** The full flattened text — this is what gets sent to the model. */
  text: string;
  /** Parallel to the input segments: [startOffset, endOffset) into `text`. */
  offsets: Array<{ start: number; end: number; seg: TranscriptSegment }>;
}

/**
 * Flatten transcript segments into a single citable string and record each
 * segment's character span within it.
 */
export function flattenTranscript(
  segments: TranscriptSegment[],
): FlattenedTranscript {
  const offsets: FlattenedTranscript["offsets"] = [];
  let cursor = 0;
  const parts: string[] = [];

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const start = cursor;
    const end = start + seg.text.length;
    offsets.push({ start, end, seg });
    parts.push(seg.text);
    cursor = end;
    // Account for the separator that join() will insert between segments.
    if (i < segments.length - 1) cursor += SEGMENT_SEPARATOR.length;
  }

  return { text: parts.join(SEGMENT_SEPARATOR), offsets };
}

/**
 * Given a [startChar, endChar) span into the flattened transcript, return the
 * start/end timestamps (seconds) it corresponds to.
 *
 * A span may overlap multiple segments; we return the earliest start time and
 * the latest end time of any overlapped segment. Clamps out-of-range offsets
 * so a slightly-off citation still resolves to something sensible rather than
 * throwing.
 */
export function charSpanToTime(
  flat: FlattenedTranscript,
  startChar: number,
  endChar: number,
): { startTime: number; endTime: number } {
  if (flat.offsets.length === 0) {
    return { startTime: 0, endTime: 0 };
  }

  // Normalize: ensure start <= end and both within [0, text.length].
  const lo = Math.max(0, Math.min(startChar, endChar));
  const hi = Math.min(flat.text.length, Math.max(startChar, endChar));

  let startTime = Number.POSITIVE_INFINITY;
  let endTime = Number.NEGATIVE_INFINITY;
  let overlapped = false;

  for (const { start, end, seg } of flat.offsets) {
    // Half-open overlap test: [lo, hi) intersects [start, end).
    // Treat a zero-width citation (lo === hi) as touching the segment that
    // contains that point.
    const intersects = lo < end && hi > start;
    const pointInside = lo === hi && lo >= start && lo <= end;
    if (intersects || pointInside) {
      overlapped = true;
      startTime = Math.min(startTime, seg.start);
      endTime = Math.max(endTime, seg.end);
    }
  }

  if (!overlapped) {
    // Fall back to the nearest segment boundary rather than throwing.
    const nearest = nearestSegment(flat, lo);
    return { startTime: nearest.seg.start, endTime: nearest.seg.end };
  }

  return { startTime, endTime };
}

function nearestSegment(flat: FlattenedTranscript, offset: number) {
  let best = flat.offsets[0];
  let bestDist = Number.POSITIVE_INFINITY;
  for (const o of flat.offsets) {
    const mid = (o.start + o.end) / 2;
    const dist = Math.abs(mid - offset);
    if (dist < bestDist) {
      bestDist = dist;
      best = o;
    }
  }
  return best;
}

/** Format seconds as H:MM:SS or M:SS for display (e.g. 754 → "12:34"). */
export function formatTimestamp(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const seconds = s % 60;
  const pad = (n: number) => n.toString().padStart(2, "0");
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  return `${minutes}:${pad(seconds)}`;
}
