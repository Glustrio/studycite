"use client";

// PDF viewer: renders a page with PDF.js and highlights the cited text span.
//
// Highlighting approach: PDF.js gives us per-item text + transform matrices for
// a page. We locate the run of text items whose concatenation contains the
// cited text, and draw translucent boxes over those items' bounding rects
// (scaled to the rendered canvas). This is robust to the API citing a span that
// crosses several text items.

import { useEffect, useRef, useState, useCallback } from "react";
import type { ClientCitation } from "./types";

interface Props {
  /** Object URL or data URL for the PDF. */
  url: string;
  /** The active citation to jump to + highlight (page citation). */
  citation?: ClientCitation | null;
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export default function PdfViewer({ url, citation }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pdfRef = useRef<any>(null);
  const [numPages, setNumPages] = useState(0);
  const [page, setPage] = useState(1);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Load the document once per url.
  useEffect(() => {
    let cancelled = false;
    setError(null);
    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist/build/pdf.mjs");
        // Worker served from /public (copied by scripts/copy-pdf-worker or postinstall).
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
        const task = pdfjs.getDocument(url);
        const doc = await task.promise;
        if (cancelled) return;
        pdfRef.current = doc;
        setNumPages(doc.numPages);
        setPage(1);
      } catch (e) {
        if (!cancelled)
          setError(e instanceof Error ? e.message : "Failed to load PDF");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [url]);

  // When a page citation arrives, jump to its page.
  useEffect(() => {
    if (citation && citation.location.type === "page") {
      setPage(citation.location.startPage);
    }
  }, [citation]);

  const renderPage = useCallback(async () => {
    const doc = pdfRef.current;
    const canvas = canvasRef.current;
    if (!doc || !canvas) return;
    const pageObj = await doc.getPage(page);
    const viewport = pageObj.getViewport({ scale: 1.3 });
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    await pageObj.render({ canvasContext: ctx, viewport }).promise;

    // Compute highlight boxes if the active citation is on this page.
    if (
      citation &&
      citation.location.type === "page" &&
      page >= citation.location.startPage &&
      page <= citation.location.endPage &&
      citation.citedText
    ) {
      const content = await pageObj.getTextContent();
      setBoxes(computeBoxes(content, viewport, citation.citedText));
    } else {
      setBoxes([]);
    }
  }, [page, citation]);

  useEffect(() => {
    renderPage();
  }, [renderPage]);

  if (error) {
    return <div className="notice error">PDF error: {error}</div>;
  }

  return (
    <div className="viewer">
      <div className="page-controls">
        <button
          className="btn secondary"
          onClick={() => setPage((p) => Math.max(1, p - 1))}
          disabled={page <= 1}
        >
          ‹ Prev
        </button>
        <span className="muted">
          Page {page} / {numPages || "…"}
        </span>
        <button
          className="btn secondary"
          onClick={() => setPage((p) => Math.min(numPages, p + 1))}
          disabled={page >= numPages}
        >
          Next ›
        </button>
      </div>
      <div className="pdf-canvas-wrap" ref={wrapRef}>
        <div style={{ position: "relative", width: "fit-content", margin: "0 auto" }}>
          <canvas ref={canvasRef} />
          <div className="highlight-layer">
            {boxes.map((b, i) => (
              <div
                key={i}
                className="hl-box"
                style={{
                  left: b.left,
                  top: b.top,
                  width: b.width,
                  height: b.height,
                }}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Find text items whose combined text contains `cited` and return their boxes
 * in canvas coordinates. Falls back to matching the longest overlapping run so
 * a near-miss still highlights something useful.
 */
function computeBoxes(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  content: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  viewport: any,
  cited: string,
): Box[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const items: any[] = content.items.filter((it: any) => "str" in it);
  const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
  const target = norm(cited);
  if (!target) return [];

  // Build a concatenated normalized string with per-item ranges.
  let concat = "";
  const ranges: Array<{ start: number; end: number; item: number }> = [];
  items.forEach((it, idx) => {
    const piece = norm(it.str) + " ";
    ranges.push({ start: concat.length, end: concat.length + piece.length, item: idx });
    concat += piece;
  });

  let matchStart = concat.indexOf(target);
  let matchEnd = matchStart + target.length;
  if (matchStart < 0) {
    // Fallback: match the first ~40 chars of the citation.
    const short = target.slice(0, 40);
    matchStart = concat.indexOf(short);
    if (matchStart < 0) return [];
    matchEnd = matchStart + short.length;
  }

  const boxes: Box[] = [];
  for (const r of ranges) {
    // Item overlaps the matched span?
    if (r.end <= matchStart || r.start >= matchEnd) continue;
    const it = items[r.item];
    // PDF.js transform: [a, b, c, d, e, f]; e,f is the origin in PDF space.
    const tx = it.transform;
    const [, , , , e, f] = tx;
    const fontHeight = Math.hypot(tx[1], tx[3]) || it.height || 10;
    const width = it.width;
    // Convert PDF-space (origin bottom-left) to viewport/canvas space.
    const vx = e;
    const vy = f;
    const [left, topBaseline] = viewport.convertToViewportPoint(vx, vy);
    boxes.push({
      left,
      top: topBaseline - fontHeight,
      width: width * (viewport.scale ?? 1),
      height: fontHeight * 1.2,
    });
  }
  return boxes;
}
