// ─────────────────────────────────────────────────────────────────────────────
// Flashcard / quiz generation, grounded in source citations.
//
// Constraint: the Anthropic API rejects citations + structured outputs
// (output_config.format) together. So we can't ask for clean JSON *and* get
// citations. Workaround: generate cited prose in a delimited card format, then
// parse cards out of the cited answer blocks — each card keeps the citation(s)
// that were attached to its text. This preserves the "every card links to its
// source" requirement.
//
// Uses the same streaming client; we collect the full answer, then parse.
// Server-only.
// ─────────────────────────────────────────────────────────────────────────────

import type { Citation, Flashcard, SourceDoc, Chunk } from "./types";
import { askWithCitations } from "./anthropic";

const FLASHCARD_INSTRUCTION = `Generate study flashcards from the provided materials. Output ONLY flashcards, one per block, in exactly this format:

Q: <question>
A: <answer>

Separate each card with a blank line. Base every card strictly on the materials — the API will attach a citation to the exact source span behind each card. Do not invent facts. Aim for 5–10 cards covering the key concepts. Put each card's most source-grounded sentence in the A: line so it gets cited.`;

export interface GeneratedFlashcards {
  cards: Flashcard[];
  /** True if the model produced text we couldn't parse into cards. */
  hadUnparsed: boolean;
  /** Terminal status from the stream. */
  status: "ok" | "no_key" | "refusal" | "error";
  message?: string;
}

/**
 * Collect a cited answer for the flashcard prompt, tracking which citation is
 * "active" as text streams, then parse Q/A cards and attach the citation that
 * was in effect for each card's answer text.
 */
export async function generateFlashcards(opts: {
  sources?: SourceDoc[];
  chunks?: Chunk[];
}): Promise<GeneratedFlashcards> {
  // Accumulate text with per-position citation tracking. We record, for each
  // character position in the concatenated text, the most recent citation.
  let fullText = "";
  const citationMarks: Array<{ at: number; citation: Citation }> = [];

  let status: GeneratedFlashcards["status"] = "ok";
  let message: string | undefined;

  const stream = askWithCitations({
    question: FLASHCARD_INSTRUCTION,
    sources: opts.sources,
    chunks: opts.chunks,
  });

  for await (const ev of stream) {
    if (ev.type === "text" && ev.text) {
      fullText += ev.text;
    } else if (ev.type === "citation" && ev.citation) {
      // Citation applies around the current end of text.
      citationMarks.push({ at: fullText.length, citation: ev.citation });
    } else if (ev.type === "no_key") {
      return { cards: [], hadUnparsed: false, status: "no_key", message: ev.message };
    } else if (ev.type === "refusal") {
      status = "refusal";
      message = ev.message;
    } else if (ev.type === "error") {
      return { cards: [], hadUnparsed: false, status: "error", message: ev.message };
    }
  }

  const { cards, hadUnparsed } = parseFlashcards(fullText, citationMarks);
  return { cards, hadUnparsed, status, message };
}

/**
 * Parse "Q: ... / A: ..." blocks. For each card, attach the citation whose mark
 * falls within the card's text span (prefer one landing in the A: portion).
 * Exported for unit testing.
 */
export function parseFlashcards(
  text: string,
  marks: Array<{ at: number; citation: Citation }>,
): { cards: Flashcard[]; hadUnparsed: boolean } {
  const cards: Flashcard[] = [];
  let hadUnparsed = false;

  // Split into blocks on blank lines.
  const blocks = text.split(/\n\s*\n/);
  let cursor = 0;
  for (const block of blocks) {
    const blockStart = text.indexOf(block, cursor);
    const blockEnd = blockStart + block.length;
    cursor = blockEnd;

    const qMatch = block.match(/Q:\s*([\s\S]*?)(?:\nA:|$)/i);
    const aMatch = block.match(/A:\s*([\s\S]*)$/i);
    if (!qMatch || !aMatch) {
      if (block.trim().length > 0) hadUnparsed = true;
      continue;
    }
    const front = qMatch[1].trim();
    const back = aMatch[1].trim();
    if (!front || !back) {
      hadUnparsed = true;
      continue;
    }

    // Find a citation mark inside this block; prefer marks after the "A:".
    const aIndex = blockStart + block.toUpperCase().indexOf("A:");
    const inBlock = marks.filter((m) => m.at >= blockStart && m.at <= blockEnd + 1);
    const inAnswer = inBlock.filter((m) => m.at >= aIndex);
    const chosen = (inAnswer[0] ?? inBlock[0])?.citation;

    if (!chosen) {
      // A card with no citation violates the grounding rule — keep it but flag.
      hadUnparsed = true;
      continue;
    }
    cards.push({ front, back, citation: chosen });
  }

  return { cards, hadUnparsed };
}
