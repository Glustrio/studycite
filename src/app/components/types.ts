// Client-side view types. Mirror the server's Citation/AnswerBlock but kept
// here so components don't import server-only modules.

export interface ClientCitation {
  sourceId: string;
  sourceTitle: string;
  sourceKind: "pdf" | "video";
  citedText: string;
  location:
    | { type: "page"; startPage: number; endPage: number }
    | {
        type: "char";
        startChar: number;
        endChar: number;
        startTime: number;
        endTime: number;
      };
}

/** A rendered answer segment: a run of text plus any citations that ended it. */
export interface AnswerSegment {
  blockIndex: number;
  text: string;
  citations: ClientCitation[];
}

export interface SourceSummary {
  id: string;
  kind: "pdf" | "video";
  title: string;
  pageCount?: number;
  segmentCount?: number;
  /** Client-only: object URL for local playback (videos) / rendering (pdf). */
  objectUrl?: string;
}

export interface ChatMessage {
  role: "user" | "assistant";
  text: string;
  segments?: AnswerSegment[];
  notice?: { kind: "warn" | "error" | "info"; text: string };
  usage?: { inputTokens: number; outputTokens: number; costUsd: number };
  streaming?: boolean;
}
