"use client";

// Renders a (possibly still-streaming) answer: text with inline clickable
// citation chips, and visual flagging of uncited claims.

import type { AnswerSegment, ClientCitation } from "./types";
import { formatTimestamp } from "@/lib/transcript";

interface Props {
  segments: AnswerSegment[];
  streaming?: boolean;
  onCitationClick: (c: ClientCitation) => void;
}

function chipLabel(c: ClientCitation): string {
  if (c.location.type === "page") {
    const { startPage, endPage } = c.location;
    const pages = startPage === endPage ? `p.${startPage}` : `pp.${startPage}–${endPage}`;
    return `${shorten(c.sourceTitle)} ${pages}`;
  }
  return `${shorten(c.sourceTitle)} ${formatTimestamp(c.location.startTime)}`;
}

function shorten(title: string, max = 18): string {
  return title.length > max ? title.slice(0, max - 1) + "…" : title;
}

/** A block is "uncited" if it has no citations and is a substantive claim. */
function isUncited(seg: AnswerSegment): boolean {
  return seg.citations.length === 0 && seg.text.trim().length >= 40;
}

export default function AnswerView({
  segments,
  streaming,
  onCitationClick,
}: Props) {
  return (
    <div className="answer">
      {segments.map((seg, i) => (
        <span key={i}>
          <span className={isUncited(seg) ? "uncited" : undefined}>
            {seg.text}
          </span>
          {seg.citations.map((c, j) => (
            <span
              key={j}
              className="citation-chip"
              title={`"${c.citedText}"`}
              onClick={() => onCitationClick(c)}
            >
              {chipLabel(c)}
            </span>
          ))}
        </span>
      ))}
      {streaming && <span className="spinner" style={{ marginLeft: 6 }} />}
    </div>
  );
}
