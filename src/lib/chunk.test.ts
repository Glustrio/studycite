import { describe, it, expect } from "vitest";
import { chunkPdf, chunkTranscript, type PdfPageText } from "./chunk";
import { flattenTranscript } from "./transcript";
import type { TranscriptSegment } from "./types";

describe("chunkPdf", () => {
  const pages: PdfPageText[] = [
    { page: 1, text: "Alpha beta gamma. " .repeat(200) }, // long -> multiple chunks
    { page: 2, text: "Short page two." },
    { page: 3, text: "   " }, // whitespace only -> no chunks
  ];

  it("preserves page numbers on every chunk", () => {
    const chunks = chunkPdf("s1", "Doc", pages, { size: 300, overlap: 50 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.location.type).toBe("page");
      if (c.location.type === "page") {
        expect(c.location.startPage).toBe(c.location.endPage);
        expect([1, 2]).toContain(c.location.startPage);
      }
    }
  });

  it("never spans pages (page 1 chunks stay page 1)", () => {
    const chunks = chunkPdf("s1", "Doc", pages, { size: 300, overlap: 50 });
    const page1 = chunks.filter(
      (c) => c.location.type === "page" && c.location.startPage === 1,
    );
    // Every page-1 chunk's text is a substring of page 1's text.
    for (const c of page1) {
      expect(pages[0].text).toContain(c.text);
    }
  });

  it("skips whitespace-only pages", () => {
    const chunks = chunkPdf("s1", "Doc", pages, { size: 300, overlap: 50 });
    const page3 = chunks.filter(
      (c) => c.location.type === "page" && c.location.startPage === 3,
    );
    expect(page3).toHaveLength(0);
  });

  it("short text yields a single chunk", () => {
    const chunks = chunkPdf("s1", "Doc", [{ page: 1, text: "Tiny." }], {
      size: 300,
      overlap: 50,
    });
    expect(chunks).toHaveLength(1);
    expect(chunks[0].text).toBe("Tiny.");
  });
});

describe("chunkTranscript", () => {
  const segments: TranscriptSegment[] = Array.from({ length: 10 }, (_, i) => ({
    start: i * 10,
    end: i * 10 + 10,
    text: `Segment number ${i} discusses topic ${i}.`,
  }));
  const flat = flattenTranscript(segments);

  it("records char span and resolved timestamps on each chunk", () => {
    const chunks = chunkTranscript("v1", "Lecture", flat, {
      size: 80,
      overlap: 20,
    });
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.location.type).toBe("char");
      if (c.location.type === "char") {
        expect(c.location.endChar).toBeGreaterThan(c.location.startChar);
        expect(c.location.endTime).toBeGreaterThanOrEqual(c.location.startTime);
        // Timestamps are within the transcript's range.
        expect(c.location.startTime).toBeGreaterThanOrEqual(0);
        expect(c.location.endTime).toBeLessThanOrEqual(100);
      }
    }
  });

  it("chunk text matches the flattened text at its offsets", () => {
    const chunks = chunkTranscript("v1", "Lecture", flat, {
      size: 80,
      overlap: 20,
    });
    for (const c of chunks) {
      if (c.location.type === "char") {
        expect(flat.text.slice(c.location.startChar, c.location.endChar)).toBe(
          c.text,
        );
      }
    }
  });

  it("terminates even when overlap >= size (normalized)", () => {
    const chunks = chunkTranscript("v1", "Lecture", flat, {
      size: 50,
      overlap: 999,
    });
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks.length).toBeLessThan(1000);
  });
});
