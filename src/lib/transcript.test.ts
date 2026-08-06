import { describe, it, expect } from "vitest";
import {
  flattenTranscript,
  charSpanToTime,
  formatTimestamp,
  SEGMENT_SEPARATOR,
} from "./transcript";
import type { TranscriptSegment } from "./types";

const segments: TranscriptSegment[] = [
  { start: 0, end: 5, text: "Welcome to the lecture." }, // len 23
  { start: 5, end: 12, text: "Today we cover mitosis." }, // len 23
  { start: 12, end: 20, text: "Mitosis has four phases." }, // len 24
];

describe("flattenTranscript", () => {
  it("joins segments with the separator and records offsets", () => {
    const flat = flattenTranscript(segments);
    expect(flat.text).toBe(
      "Welcome to the lecture." +
        SEGMENT_SEPARATOR +
        "Today we cover mitosis." +
        SEGMENT_SEPARATOR +
        "Mitosis has four phases.",
    );
    // First segment starts at 0.
    expect(flat.offsets[0].start).toBe(0);
    expect(flat.offsets[0].end).toBe(23);
    // Second starts after text + separator.
    expect(flat.offsets[1].start).toBe(24);
  });

  it("offsets slice back to the original segment text", () => {
    const flat = flattenTranscript(segments);
    for (const { start, end, seg } of flat.offsets) {
      expect(flat.text.slice(start, end)).toBe(seg.text);
    }
  });

  it("handles an empty transcript", () => {
    const flat = flattenTranscript([]);
    expect(flat.text).toBe("");
    expect(flat.offsets).toHaveLength(0);
  });
});

describe("charSpanToTime", () => {
  const flat = flattenTranscript(segments);

  it("maps a span inside the first segment to its time", () => {
    const { startTime, endTime } = charSpanToTime(flat, 0, 7); // "Welcome"
    expect(startTime).toBe(0);
    expect(endTime).toBe(5);
  });

  it("maps a span inside the second segment", () => {
    // "mitosis" appears in segment 2 (chars 24..47)
    const idx = flat.text.indexOf("Today");
    const { startTime, endTime } = charSpanToTime(flat, idx, idx + 5);
    expect(startTime).toBe(5);
    expect(endTime).toBe(12);
  });

  it("spans multiple segments -> earliest start, latest end", () => {
    // From within seg1 to within seg3.
    const { startTime, endTime } = charSpanToTime(flat, 5, flat.text.length - 2);
    expect(startTime).toBe(0);
    expect(endTime).toBe(20);
  });

  it("clamps out-of-range offsets instead of throwing", () => {
    const r = charSpanToTime(flat, -100, 99999);
    expect(r.startTime).toBe(0);
    expect(r.endTime).toBe(20);
  });

  it("returns zero on empty transcript", () => {
    const empty = flattenTranscript([]);
    expect(charSpanToTime(empty, 0, 10)).toEqual({ startTime: 0, endTime: 0 });
  });
});

describe("formatTimestamp", () => {
  it("formats M:SS", () => {
    expect(formatTimestamp(754)).toBe("12:34");
    expect(formatTimestamp(5)).toBe("0:05");
    expect(formatTimestamp(65)).toBe("1:05");
  });
  it("formats H:MM:SS past an hour", () => {
    expect(formatTimestamp(3661)).toBe("1:01:01");
  });
  it("floors and clamps negatives", () => {
    expect(formatTimestamp(-3)).toBe("0:00");
    expect(formatTimestamp(12.9)).toBe("0:12");
  });
});
