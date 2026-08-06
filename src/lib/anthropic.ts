// ─────────────────────────────────────────────────────────────────────────────
// Anthropic Messages API client — streaming, citation-enabled Q&A.
//
// This is the ONE place that talks to the model. It:
//   • Builds citation-enabled document blocks from sources or retrieved chunks
//     (see documents.ts) and preserves their order for document_index mapping.
//   • Streams the response, emitting incremental events the API route relays to
//     the browser via SSE: text deltas and resolved citations.
//   • Resolves each API citation to an exact source location (page or timestamp)
//     using the SentDocument resolvers.
//   • Handles the `refusal` stop reason and the "no API key" case gracefully.
//   • Logs token usage + estimated cost on every call.
//
// Server-only (reads ANTHROPIC_API_KEY). Never import from client components.
// ─────────────────────────────────────────────────────────────────────────────

import Anthropic from "@anthropic-ai/sdk";
import type { Citation, SourceDoc, Chunk } from "./types";
import {
  buildDirectDocuments,
  buildChunkDocuments,
  resolveWithSentDocs,
  type SentDocument,
  type DocumentBlockParam,
} from "./documents";
import type { ApiCitation } from "./citations";
import { makeUsageRecord, usageTracker } from "./usage";

const MODEL = process.env.STUDYCITE_MODEL || "claude-opus-5";

const SYSTEM_PROMPT = `You are StudyCite, a study assistant that answers questions using ONLY the course materials provided as documents in this conversation.

Rules:
- Answer strictly from the provided documents. Do not use outside knowledge.
- Cite your sources. Every factual claim must be grounded in a document; the API will attach citations to the exact spans you draw from, so quote and reference the material directly rather than paraphrasing loosely.
- If the documents do not contain the answer, say so plainly: "I couldn't find that in your materials." Do not guess or fill gaps with general knowledge.
- Be concise and clear. Write for a student who wants to learn, not a wall of text.`;

export interface StreamEvent {
  type: "text" | "citation" | "done" | "error" | "no_key" | "refusal";
  /** For "text": the text delta. */
  text?: string;
  /** For "citation": the resolved citation + the block index it attaches to. */
  citation?: Citation;
  blockIndex?: number;
  /** For "error"/"refusal": a human-readable message. */
  message?: string;
  /** For "done": usage summary. */
  usage?: { inputTokens: number; outputTokens: number; costUsd: number };
}

export function hasApiKey(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

function getClient(): Anthropic {
  return new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
}

export interface AskOptions {
  question: string;
  /** Direct mode: whole sources. */
  sources?: SourceDoc[];
  /** Chunked mode: retrieved chunks (takes precedence if provided). */
  chunks?: Chunk[];
}

/**
 * Ask a question over the given material and yield stream events. Uses chunked
 * documents if `chunks` is provided, otherwise direct documents from `sources`.
 *
 * Yields an ordered sequence: interleaved "text" and "citation" events, then
 * exactly one terminal event ("done", "refusal", "error", or "no_key").
 */
export async function* askWithCitations(
  opts: AskOptions,
): AsyncGenerator<StreamEvent> {
  if (!hasApiKey()) {
    yield {
      type: "no_key",
      message:
        "ANTHROPIC_API_KEY is not set. Add it to .env.local to enable AI answers. See SETUP.md.",
    };
    return;
  }

  const sent: SentDocument[] =
    opts.chunks && opts.chunks.length > 0
      ? buildChunkDocuments(opts.chunks)
      : buildDirectDocuments(opts.sources ?? []);

  if (sent.length === 0) {
    yield {
      type: "error",
      message: "No materials provided. Upload a PDF or video first.",
    };
    return;
  }

  const documentBlocks: DocumentBlockParam[] = sent.map((s) => s.block);
  const client = getClient();

  // Content = documents first, then the question text block.
  const content = [
    ...documentBlocks,
    { type: "text" as const, text: opts.question },
  ];

  let currentBlockIndex = -1;
  try {
    // Cast: our DocumentBlockParam is a structural subset of the SDK's content
    // block param union (base64/text document with citations enabled).
    const stream = client.messages.stream({
      model: MODEL,
      max_tokens: 16000,
      // Adaptive thinking is valid on opus-5 at runtime; the installed SDK
      // typings predate it, so pass via a typed-loose request object.
      ...({ thinking: { type: "adaptive" } } as object),
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: content as never }],
    });

    for await (const event of stream) {
      if (event.type === "content_block_start") {
        currentBlockIndex = event.index;
      } else if (event.type === "content_block_delta") {
        const delta = event.delta as {
          type: string;
          text?: string;
          citation?: unknown;
        };
        if (delta.type === "text_delta" && typeof delta.text === "string") {
          yield { type: "text", text: delta.text, blockIndex: currentBlockIndex };
        } else if (delta.type === "citations_delta" && delta.citation) {
          const resolved = resolveCitationDelta(delta.citation, sent);
          if (resolved) {
            yield {
              type: "citation",
              citation: resolved,
              blockIndex: currentBlockIndex,
            };
          }
        }
      }
    }

    const final = await stream.finalMessage();

    // Usage + cost logging.
    const usage = makeUsageRecord(
      final.model || MODEL,
      final.usage.input_tokens ?? 0,
      final.usage.output_tokens ?? 0,
    );
    usageTracker.record(usage);

    if (final.stop_reason === "refusal") {
      yield {
        type: "refusal",
        message:
          "The model declined to answer this request. Try rephrasing your question.",
      };
      return;
    }

    yield {
      type: "done",
      usage: {
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        costUsd: usage.estimatedCostUsd,
      },
    };
  } catch (err) {
    const message =
      err instanceof Anthropic.APIError
        ? `Anthropic API error (${err.status ?? "?"}): ${err.message}`
        : err instanceof Error
          ? err.message
          : "Unknown error contacting the model.";
    yield { type: "error", message };
  }
}

/**
 * Convert an SDK CitationsDelta.citation (page/char location) into our Citation
 * via the SentDocument resolvers. Ignores non-document citation kinds
 * (web_search / search_result) — StudyCite only sends documents.
 */
function resolveCitationDelta(
  citation: unknown,
  sent: SentDocument[],
): Citation | null {
  const c = citation as { type?: string };
  if (c.type === "page_location" || c.type === "char_location") {
    return resolveWithSentDocs(citation as ApiCitation, sent);
  }
  return null;
}

export { MODEL };
