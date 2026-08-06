import { describe, it, expect } from "vitest";
import {
  parseAnswer,
  resolveCitation,
  hasUncitedClaims,
  type ApiTextBlock,
} from "./citations";
import type { SourceDoc } from "./types";
import { flattenTranscript } from "./transcript";
import type { TranscriptSegment } from "./types";

const pdfDoc: SourceDoc = {
  id: "pdf1",
  kind: "pdf",
  title: "Biology Notes",
  pageCount: 10,
  pdfBase64: "((bytes))",
};

const segments: TranscriptSegment[] = [
  { start: 0, end: 8, text: "Mitosis divides one cell into two." },
  { start: 8, end: 16, text: "It has prophase and metaphase." },
];
const videoDoc: SourceDoc = {
  id: "vid1",
  kind: "video",
  title: "Cell Division Lecture",
  segments,
  transcriptText: flattenTranscript(segments).text,
  videoUrl: "blob:xyz",
};

describe("resolveCitation", () => {
  it("resolves a page_location to a page range", () => {
    const c = resolveCitation(
      {
        type: "page_location",
        cited_text: "The powerhouse of the cell",
        document_index: 0,
        start_page_number: 3,
        end_page_number: 3,
      },
      [pdfDoc],
    );
    expect(c).not.toBeNull();
    expect(c!.sourceKind).toBe("pdf");
    expect(c!.location).toEqual({ type: "page", startPage: 3, endPage: 3 });
    expect(c!.citedText).toBe("The powerhouse of the cell");
  });

  it("resolves a char_location to a timestamp", () => {
    const idx = videoDoc.transcriptText!.indexOf("prophase");
    const c = resolveCitation(
      {
        type: "char_location",
        cited_text: "prophase and metaphase",
        document_index: 0,
        start_char_index: idx,
        end_char_index: idx + "prophase and metaphase".length,
      },
      [videoDoc],
    );
    expect(c).not.toBeNull();
    expect(c!.sourceKind).toBe("video");
    expect(c!.location.type).toBe("char");
    if (c!.location.type === "char") {
      expect(c!.location.startTime).toBe(8);
      expect(c!.location.endTime).toBe(16);
    }
  });

  it("maps document_index to the correct source among many", () => {
    const c = resolveCitation(
      {
        type: "page_location",
        cited_text: "x",
        document_index: 1,
        start_page_number: 1,
        end_page_number: 1,
      },
      [pdfDoc, videoDoc], // index 1 -> videoDoc
    );
    expect(c!.sourceId).toBe("vid1");
  });

  it("returns null for an out-of-range document_index", () => {
    const c = resolveCitation(
      {
        type: "page_location",
        cited_text: "x",
        document_index: 99,
        start_page_number: 1,
        end_page_number: 1,
      },
      [pdfDoc],
    );
    expect(c).toBeNull();
  });
});

describe("parseAnswer", () => {
  it("produces cited and uncited blocks", () => {
    const blocks: ApiTextBlock[] = [
      { type: "text", text: "Mitosis divides a cell. " },
      {
        type: "text",
        text: "It has multiple phases.",
        citations: [
          {
            type: "page_location",
            cited_text: "phases",
            document_index: 0,
            start_page_number: 2,
            end_page_number: 2,
          },
        ],
      },
    ];
    const answer = parseAnswer(blocks, [pdfDoc]);
    expect(answer).toHaveLength(2);
    expect(answer[0].citations).toHaveLength(0); // uncited
    expect(answer[1].citations).toHaveLength(1); // cited
    expect(answer[1].citations[0].location).toEqual({
      type: "page",
      startPage: 2,
      endPage: 2,
    });
  });

  it("drops citations with bad indices but keeps the text", () => {
    const blocks: ApiTextBlock[] = [
      {
        type: "text",
        text: "Claim.",
        citations: [
          {
            type: "page_location",
            cited_text: "x",
            document_index: 42,
            start_page_number: 1,
            end_page_number: 1,
          },
        ],
      },
    ];
    const answer = parseAnswer(blocks, [pdfDoc]);
    expect(answer[0].text).toBe("Claim.");
    expect(answer[0].citations).toHaveLength(0);
  });
});

describe("hasUncitedClaims", () => {
  it("flags a long uncited block", () => {
    const answer = parseAnswer(
      [
        {
          type: "text",
          text: "This is a fairly long uncited claim that should be flagged as unsupported.",
        },
      ],
      [pdfDoc],
    );
    expect(hasUncitedClaims(answer)).toBe(true);
  });

  it("ignores short connective blocks", () => {
    const answer = parseAnswer([{ type: "text", text: ", and " }], [pdfDoc]);
    expect(hasUncitedClaims(answer)).toBe(false);
  });
});
