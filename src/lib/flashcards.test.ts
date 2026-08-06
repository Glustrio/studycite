import { describe, it, expect } from "vitest";
import { parseFlashcards } from "./flashcards";
import type { Citation } from "./types";

function pageCite(page: number, text = "cited"): Citation {
  return {
    sourceId: "s1",
    sourceTitle: "Doc",
    sourceKind: "pdf",
    citedText: text,
    location: { type: "page", startPage: page, endPage: page },
  };
}

describe("parseFlashcards", () => {
  it("parses Q/A blocks and attaches an in-block citation", () => {
    const text = "Q: What is mitosis?\nA: Cell division into two nuclei.\n\nQ: Phases?\nA: Prophase, metaphase, anaphase, telophase.";
    // Mark a citation inside the first block's answer, and one in the second.
    const aPos1 = text.indexOf("Cell division");
    const aPos2 = text.indexOf("Prophase");
    const marks = [
      { at: aPos1 + 3, citation: pageCite(2) },
      { at: aPos2 + 3, citation: pageCite(3) },
    ];
    const { cards, hadUnparsed } = parseFlashcards(text, marks);
    expect(cards).toHaveLength(2);
    expect(cards[0].front).toBe("What is mitosis?");
    expect(cards[0].back).toContain("Cell division");
    expect(cards[0].citation.location).toEqual({
      type: "page",
      startPage: 2,
      endPage: 2,
    });
    expect(cards[1].citation.location).toEqual({
      type: "page",
      startPage: 3,
      endPage: 3,
    });
    expect(hadUnparsed).toBe(false);
  });

  it("prefers a citation landing in the A: portion", () => {
    const text = "Q: Define ATP.\nA: The energy currency of the cell.";
    const qPos = text.indexOf("Define");
    const aPos = text.indexOf("energy");
    const marks = [
      { at: qPos, citation: pageCite(1, "question-side") },
      { at: aPos, citation: pageCite(9, "answer-side") },
    ];
    const { cards } = parseFlashcards(text, marks);
    expect(cards).toHaveLength(1);
    if (cards[0].citation.location.type === "page") {
      expect(cards[0].citation.location.startPage).toBe(9);
    }
  });

  it("drops a card that has no citation and flags unparsed", () => {
    const text = "Q: Uncited?\nA: This answer has no citation mark.";
    const { cards, hadUnparsed } = parseFlashcards(text, []);
    expect(cards).toHaveLength(0);
    expect(hadUnparsed).toBe(true);
  });

  it("flags malformed blocks but still parses good ones", () => {
    const text = "not a card at all\n\nQ: Good?\nA: Yes it is.";
    const aPos = text.indexOf("Yes it is");
    const marks = [{ at: aPos + 2, citation: pageCite(5) }];
    const { cards, hadUnparsed } = parseFlashcards(text, marks);
    expect(cards).toHaveLength(1);
    expect(cards[0].front).toBe("Good?");
    expect(hadUnparsed).toBe(true);
  });
});
