import { describe, it, expect } from "vitest";
import {
  buildDirectDocuments,
  buildChunkDocuments,
  resolveWithSentDocs,
  chunkTitle,
} from "./documents";
import { flattenTranscript } from "./transcript";
import type { SourceDoc, Chunk, TranscriptSegment } from "./types";

const pdf: SourceDoc = {
  id: "pdf1",
  kind: "pdf",
  title: "Notes",
  pdfBase64: "QkFTRTY0",
};
const segments: TranscriptSegment[] = [
  { start: 0, end: 10, text: "Intro to cells." },
  { start: 10, end: 20, text: "The nucleus holds DNA." },
];
const video: SourceDoc = {
  id: "vid1",
  kind: "video",
  title: "Lecture",
  segments,
  transcriptText: flattenTranscript(segments).text,
};

describe("buildDirectDocuments", () => {
  it("emits a base64 PDF block with citations enabled", () => {
    const [sent] = buildDirectDocuments([pdf]);
    expect(sent.block.type).toBe("document");
    expect(sent.block.source.type).toBe("base64");
    expect(sent.block.citations.enabled).toBe(true);
    if (sent.block.source.type === "base64") {
      expect(sent.block.source.media_type).toBe("application/pdf");
      expect(sent.block.source.data).toBe("QkFTRTY0");
    }
  });

  it("emits a text block for a video transcript", () => {
    const [sent] = buildDirectDocuments([video]);
    expect(sent.block.source.type).toBe("text");
  });

  it("resolves a page citation on a PDF doc", () => {
    const sent = buildDirectDocuments([pdf]);
    const c = resolveWithSentDocs(
      {
        type: "page_location",
        cited_text: "cells",
        document_index: 0,
        start_page_number: 4,
        end_page_number: 5,
      },
      sent,
    );
    expect(c!.location).toEqual({ type: "page", startPage: 4, endPage: 5 });
  });

  it("resolves a char citation on a video doc to a timestamp", () => {
    const sent = buildDirectDocuments([video]);
    const text = video.transcriptText!;
    const idx = text.indexOf("nucleus");
    const c = resolveWithSentDocs(
      {
        type: "char_location",
        cited_text: "nucleus holds DNA",
        document_index: 0,
        start_char_index: idx,
        end_char_index: idx + "nucleus holds DNA".length,
      },
      sent,
    );
    expect(c!.location.type).toBe("char");
    if (c!.location.type === "char") {
      expect(c!.location.startTime).toBe(10);
      expect(c!.location.endTime).toBe(20);
    }
  });

  it("keeps document order for index mapping", () => {
    const sent = buildDirectDocuments([pdf, video]);
    const c = resolveWithSentDocs(
      {
        type: "char_location",
        cited_text: "x",
        document_index: 1,
        start_char_index: 0,
        end_char_index: 3,
      },
      sent,
    );
    expect(c!.sourceId).toBe("vid1");
  });
});

describe("buildChunkDocuments", () => {
  const pageChunk: Chunk = {
    sourceId: "pdf1",
    sourceTitle: "Notes",
    sourceKind: "pdf",
    text: "Mitochondria produce ATP.",
    location: { type: "page", startPage: 7, endPage: 7 },
  };
  const videoChunk: Chunk = {
    sourceId: "vid1",
    sourceTitle: "Lecture",
    sourceKind: "video",
    text: "The nucleus holds DNA.",
    location: {
      type: "char",
      startChar: 16,
      endChar: 38,
      startTime: 10,
      endTime: 20,
    },
  };

  it("resolves to the chunk's ORIGINAL page, ignoring chunk-relative offsets", () => {
    const sent = buildChunkDocuments([pageChunk]);
    const c = resolveWithSentDocs(
      {
        type: "char_location", // even a char citation on a page chunk...
        cited_text: "ATP",
        document_index: 0,
        start_char_index: 0,
        end_char_index: 3,
      },
      sent,
    );
    // ...resolves to page 7, not to an offset.
    expect(c!.location).toEqual({ type: "page", startPage: 7, endPage: 7 });
  });

  it("resolves a video chunk to its stored timestamps", () => {
    const sent = buildChunkDocuments([videoChunk]);
    const c = resolveWithSentDocs(
      {
        type: "char_location",
        cited_text: "nucleus",
        document_index: 0,
        start_char_index: 0,
        end_char_index: 7,
      },
      sent,
    );
    expect(c!.location).toEqual(videoChunk.location);
  });

  it("titles chunks with their location", () => {
    expect(chunkTitle(pageChunk)).toBe("Notes — p.7");
    expect(chunkTitle(videoChunk)).toBe("Lecture — transcript");
  });
});
