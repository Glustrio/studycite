import { describe, it, expect } from "vitest";
import { Bm25Index, tokenize, retrieveTopK } from "./retrieval";
import type { Chunk } from "./types";

function pdfChunk(id: string, page: number, text: string): Chunk {
  return {
    sourceId: id,
    sourceTitle: "Doc",
    sourceKind: "pdf",
    text,
    location: { type: "page", startPage: page, endPage: page },
  };
}

const chunks: Chunk[] = [
  pdfChunk("s1", 1, "The mitochondria is the powerhouse of the cell."),
  pdfChunk("s1", 2, "Photosynthesis occurs in the chloroplast of plant cells."),
  pdfChunk("s1", 3, "Mitosis is the process of cell division into two nuclei."),
  pdfChunk("s1", 4, "The cell membrane regulates what enters and exits."),
];

describe("tokenize", () => {
  it("lowercases, strips punctuation, splits", () => {
    expect(tokenize("Hello, World! It's 42.")).toEqual([
      "hello",
      "world",
      "it",
      "s",
      "42",
    ]);
  });
});

describe("Bm25Index", () => {
  it("ranks the most relevant chunk first", () => {
    const idx = new Bm25Index(chunks);
    const hits = idx.search("photosynthesis chloroplast", 2);
    expect(hits[0].text).toContain("Photosynthesis");
  });

  it("distinguishes mitosis from mitochondria", () => {
    const idx = new Bm25Index(chunks);
    const hits = idx.search("cell division mitosis", 1);
    expect(hits[0].location.type).toBe("page");
    if (hits[0].location.type === "page") {
      expect(hits[0].location.startPage).toBe(3);
    }
  });

  it("returns nothing when no terms overlap", () => {
    const idx = new Bm25Index(chunks);
    expect(idx.search("xylophone quasar", 3)).toHaveLength(0);
  });

  it("respects k", () => {
    const idx = new Bm25Index(chunks);
    expect(idx.search("cell", 2).length).toBeLessThanOrEqual(2);
  });

  it("reports size", () => {
    expect(new Bm25Index(chunks).size).toBe(4);
  });
});

describe("retrieveTopK", () => {
  it("preserves location metadata through retrieval", () => {
    const hits = retrieveTopK(chunks, "mitosis division", 1);
    expect(hits).toHaveLength(1);
    expect(hits[0].location).toEqual({ type: "page", startPage: 3, endPage: 3 });
  });

  it("falls back to first-k when nothing matches", () => {
    const hits = retrieveTopK(chunks, "zzzz nomatch", 2);
    expect(hits).toHaveLength(2);
    expect(hits[0]).toBe(chunks[0]);
  });
});
